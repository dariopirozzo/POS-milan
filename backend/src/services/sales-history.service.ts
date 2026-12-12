import { Types } from 'mongoose';
import { ArcaAttempt } from '../models/ArcaAttempt';
import { Business } from '../models/Business';
import { Sale } from '../models/Sale';
import { AppError } from '../utils/appError';
import { roundAmount } from '../utils/sales';
import { afipBillingService, canCreditInvoice, creditNoteOperationKey } from './afip-billing.service';
import { withHistoricalSaleLines, type HistoricalSaleLine } from './historical-sale-lines';
import { salesService } from './sales.service';

const timeZone = 'America/Argentina/Buenos_Aires';

export function salesHistoryRange(from: string, to: string) {
  const start = new Date(from + 'T00:00:00-03:00');
  const end = new Date(to + 'T23:59:59.999-03:00');
  if (!Number.isFinite(+start) || !Number.isFinite(+end) || from > to ||
      new Date(+start - 3 * 3600000).toISOString().slice(0, 10) !== from ||
      new Date(+end - 3 * 3600000).toISOString().slice(0, 10) !== to) {
    throw new AppError('El período de ventas es inválido', 400);
  }
  return { start, end };
}

const receiptLabels: Record<string, string> = {
  EFE: 'Efectivo', DEP: 'Depósito', TAR: 'Tarjeta', BON: 'Bonificación',
  RSU: 'Resumen', COM: 'Compensación',
};

type LegacyLink = { IdImputacion: number; Tipo: string; Importe: number };
type LegacyPayment = { Item: number; Tipo: string; Importe: number; Anulado?: boolean };
type LegacySale = {
  _id: Types.ObjectId; IdMovimiento: number; IdEntidad: number; Fecha: string; FechaAlta?: string;
  FechaBaja?: string | null; UserAlta?: string; Numero: string; Tipo: string; comprobante?: string;
  ImpTotal: number; Signo: number; CAE?: string; VtoCAE?: string;
  CodigoAFIP?: string | number;
  detalle?: HistoricalSaleLine[]; imputaciones?: LegacyLink[]; pagosDirectos?: LegacyPayment[];
};

function db() {
  return Sale.db.db!;
}

function legacyPaymentLabel(code: string) {
  return receiptLabels[code] ?? code;
}

function historicalInvoice(sale: LegacySale) {
  const number = /^(\d{4,5})-?(\d{8})$/.exec(String(sale.Numero ?? '').trim());
  if (!number || sale.Tipo !== 'F' || sale.Signo !== 1 || !Number(number[1]) || !Number(number[2])) return null;
  const invoice = {
    provider: 'arca' as const,
    pointOfSale: Number(number[1]),
    voucherNumber: Number(number[2]),
    voucherType: Number(sale.CodigoAFIP),
    cae: String(sale.CAE ?? '').trim(),
    fiscalDate: sale.Fecha,
    total: roundAmount(sale.ImpTotal),
  };
  return canCreditInvoice(invoice) && invoice.total > 0 ? invoice : null;
}

function findHistoricalSale(businessId: Types.ObjectId, id: number, customerDsiId?: number) {
  return db().collection<LegacySale>('sales').findOne({
    businessId, source: 'dsi', IdMovimiento: id,
    ...(customerDsiId === undefined ? {} : { IdEntidad: customerDsiId, Tipo: 'F', FechaBaja: null }),
  });
}

async function hasLinkedCredit(businessId: Types.ObjectId, sale: LegacySale) {
  const ids = (sale.imputaciones ?? []).filter(({ Tipo }) => Tipo === 'C').map(({ IdImputacion }) => IdImputacion);
  if (!ids.length) return false;
  const notes = await db().collection<LegacySale>('sales').find({
    businessId, source: 'dsi', IdMovimiento: { $in: ids }, Tipo: 'C',
  }, { projection: { CAE: 1 } }).toArray();
  return notes.some(({ CAE }) => /^\d{14}$/.test(String(CAE ?? '').trim()) && Number(CAE) > 0);
}

async function resolveLegacyReferences(businessId: Types.ObjectId, sales: LegacySale[]) {
  const receiptIds = sales.flatMap(sale => (sale.imputaciones ?? []).filter(link => link.Tipo === 'P').map(link => link.IdImputacion));
  const entityIds = sales.map(sale => sale.IdEntidad).filter(id => id > 0);
  const [entities, receipts] = await Promise.all([
    db().collection('customers').find({ businessId, dsiId: { $in: entityIds } }, { projection: { dsiId: 1, 'legacyDsi.Nombre': 1 } }).toArray(),
    db().collection('receipts').find({ businessId, source: 'dsi', IdMovimiento: { $in: receiptIds } }, {
      projection: { IdMovimiento: 1, Numero: 1, FechaBaja: 1, Fecha: 1, pagos: 1 },
    }).toArray(),
  ]);
  return {
    names: new Map(entities.map(entity => [Number(entity.dsiId), String(entity.legacyDsi?.Nombre ?? '')])),
    receipts: new Map(receipts.map(receipt => [Number(receipt.IdMovimiento), receipt])),
  };
}

function mapLegacySale(sale: LegacySale, refs: Awaited<ReturnType<typeof resolveLegacyReferences>>) {
  const cae = /^\d{14}$/.test(String(sale.CAE ?? '').trim()) && Number(sale.CAE) > 0 ? String(sale.CAE).trim() : null;
  const payments = (sale.imputaciones ?? []).flatMap(link => {
    if (link.Tipo !== 'P') return [];
    const receipt = refs.receipts.get(link.IdImputacion);
    if (!receipt || receipt.FechaBaja) return [];
    return [{
      id: link.IdImputacion, number: String(receipt.Numero ?? link.IdImputacion), date: String(receipt.Fecha ?? ''),
      applied: link.Importe, methods: [...new Set(((receipt.pagos ?? []) as LegacyPayment[])
        .filter(payment => !payment.Anulado).map(payment => legacyPaymentLabel(payment.Tipo)))],
    }];
  });
  const methods = [...new Set([
    ...payments.flatMap(payment => payment.methods),
    ...(sale.pagosDirectos ?? []).filter(payment => !payment.Anulado).map(payment => legacyPaymentLabel(payment.Tipo)),
  ])];
  return {
    id: 'historico-' + sale.IdMovimiento,
    createdAt: new Date(sale.Fecha + (sale.FechaAlta?.slice(10) || 'T00:00:00') + '-03:00').toISOString(),
    status: sale.FechaBaja ? 'cancelled' : 'completed',
    ticketNumber: null,
    total: roundAmount(sale.ImpTotal * sale.Signo),
    itemCount: (sale.detalle ?? []).reduce((total, item) => total + item.Cantidad, 0),
    customer: refs.names.has(sale.IdEntidad) ? { name: refs.names.get(sale.IdEntidad)! }
      : sale.IdEntidad > 0 ? { name: 'Cliente #' + sale.IdEntidad } : null,
    soldBy: sale.UserAlta ? { name: sale.UserAlta } : null,
    paymentMethod: null,
    paymentBreakdown: [],
    billingStatus: cae ? 'billed' : 'not_applicable',
    historical: {
      number: sale.Numero,
      document: sale.comprobante ?? (sale.Tipo === 'C' ? 'Nota de crédito' : 'Comprobante de venta'),
      cae,
      caeDueDate: sale.VtoCAE ?? null,
      paymentLabel: methods.length ? methods.join(' / ') : payments.length ? 'Cobro registrado' : 'Sin cobro vinculado',
    },
  };
}

export const salesHistoryService = {
  async list(business: string, from: string, to: string, page: number, limit: number, includeHistorical = true) {
    const owner = new Types.ObjectId(business);
    const { start, end } = salesHistoryRange(from, to);
    const native = { businessId: owner, source: { $ne: 'dsi' }, status: { $ne: 'cancelled' }, createdAt: { $gte: start, $lte: end } };
    const legacy = { businessId: owner, source: 'dsi', Fecha: { $gte: from, $lte: to } };
    const skip = (page - 1) * limit;
    const prefix = skip + limit;
    const [keys, nativeCount, legacyCount] = await Promise.all([
      Sale.aggregate([
        { $match: { businessId: owner, $or: [
          ...(includeHistorical ? [legacy] : []),
          { source: { $ne: 'dsi' }, status: { $ne: 'cancelled' }, createdAt: { $gte: start, $lte: end } },
        ] } },
        { $project: {
          order: { $cond: [
            { $eq: ['$source', 'dsi'] },
            { $concat: ['$Fecha', { $substrBytes: [{ $ifNull: ['$FechaAlta', '0000-00-00T00:00:00'] }, 10, 9] }, '.000'] },
            { $dateToString: { date: '$createdAt', timezone: timeZone } },
          ] },
          migrated: { $eq: ['$source', 'dsi'] },
        } },
        { $sort: { order: -1, _id: -1 } },
        { $limit: prefix },
        { $skip: skip },
        { $limit: limit },
      ]),
      Sale.countDocuments(native),
      includeHistorical ? db().collection('sales').countDocuments(legacy) : 0,
    ]);

    const [currentRows, importedRows] = await Promise.all([
      salesService.listSales(business, limit, keys.filter(key => !key.migrated).map(key => key._id)),
      db().collection<LegacySale>('sales').find({ businessId: owner, source: 'dsi', _id: { $in: keys.filter(key => key.migrated).map(key => key._id) } }).toArray(),
    ]);
    const [refs, hydrated] = await Promise.all([resolveLegacyReferences(owner, importedRows), withHistoricalSaleLines(importedRows)]);
    const currentMap = new Map(currentRows.map(row => [row.id, row]));
    const importedMap = new Map(hydrated.map(row => [String(row._id), mapLegacySale(row, refs)]));
    const items = keys.map(key => (key.migrated ? importedMap : currentMap).get(String(key._id))).filter(Boolean);
    return { items, total: nativeCount + legacyCount };
  },

  async getLegacy(business: string, id: number, customerDsiId?: number) {
    const businessId = new Types.ObjectId(business);
    const document = await findHistoricalSale(businessId, id, customerDsiId);
    if (!document) throw new AppError('Comprobante no encontrado', 404);
    const [raw] = await withHistoricalSaleLines([document]);
    const lines = raw.detalle ?? [];
    const invoice = historicalInvoice(raw);
    const [refs, products, attempt, linkedCredit] = await Promise.all([
      resolveLegacyReferences(businessId, [raw]),
      db().collection('products').find({ businessId, dsiId: { $in: lines.map(line => Number(line.CodArticulo)).filter(Number.isFinite) } }, {
        projection: { dsiId: 1, name: 1 },
      }).toArray(),
      invoice ? ArcaAttempt.findOne({ operationKey: creditNoteOperationKey(String(raw._id)), current: true })
        .select('invoice creditNoteReason state').lean() : null,
      invoice ? hasLinkedCredit(businessId, raw) : false,
    ]);
    const names = new Map(products.map(row => [String(row.dsiId), String(row.name)]));
    return {
      ...mapLegacySale(raw, refs),
      fiscalReference: invoice,
      canIssueCreditNote: Boolean(invoice && !raw.FechaBaja && !linkedCredit),
      linkedCredit,
      creditNote: attempt?.invoice ? { ...attempt.invoice, reason: attempt.creditNoteReason ?? '' } : null,
      creditNotePending: attempt?.state === 'pending',
      creditNoteReason: attempt?.creditNoteReason,
      items: lines.map(line => ({
        id: line.Renglon, name: line.Descripcion?.trim() || names.get(line.CodArticulo) || line.CodArticulo,
        barcode: line.CodArticulo, quantity: line.Cantidad, unitNet: line.ImpUnitario,
        net: line.ImpNeto, vat: line.PorIva ?? 0, internalTax: line.ImpInt ?? 0,
      })),
      allocations: (raw.imputaciones ?? []).map(link => {
        const receipt = refs.receipts.get(link.IdImputacion);
        const methods = ((receipt?.pagos ?? []) as LegacyPayment[]).filter(payment => !payment.Anulado)
          .map(payment => legacyPaymentLabel(payment.Tipo));
        return {
          id: link.IdImputacion, type: link.Tipo, amount: link.Importe,
          number: String(receipt?.Numero ?? link.IdImputacion), methods: [...new Set(methods)],
          cancelled: Boolean(receipt?.FechaBaja),
        };
      }),
    };
  },

  async issueLegacyCreditNote(business: string, id: number, reason: string) {
    const businessId = new Types.ObjectId(business);
    const sale = await findHistoricalSale(businessId, id);
    if (!sale) throw new AppError('Comprobante no encontrado', 404);
    const invoice = historicalInvoice(sale);
    if (!invoice) throw new AppError('El comprobante debe ser una factura autorizada por ARCA', 400);

    const saleId = String(sale._id);
    const approved = await ArcaAttempt.exists({ operationKey: creditNoteOperationKey(saleId), state: 'approved' });
    if (!approved) {
      if (sale.FechaBaja || await hasLinkedCredit(businessId, sale)) {
        throw new AppError('La factura está anulada o ya tiene una nota de crédito vinculada en DSI', 409);
      }
      const issuer = await Business.findById(businessId);
      if (!issuer) throw new AppError('Comercio no encontrado', 404);
      await afipBillingService.createCreditNote(issuer, saleId, invoice, reason);
    }
    return this.getLegacy(business, id);
  },
};
