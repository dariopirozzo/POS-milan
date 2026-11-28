import { Types } from 'mongoose';
import { Sale } from '../models/Sale';
import { AppError } from '../utils/appError';
import { roundAmount } from '../utils/sales';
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
type LegacyLine = {
  Renglon: number; CodArticulo: string; Descripcion?: string; Cantidad: number;
  ImpUnitario: number; ImpNeto: number; PorIva?: number; ImpInt?: number;
};
type LegacySale = {
  _id: Types.ObjectId; IdMovimiento: number; IdEntidad: number; Fecha: string; FechaAlta?: string;
  FechaBaja?: string; UserAlta?: string; Numero: string; Tipo: string; comprobante?: string;
  ImpTotal: number; Signo: number; CAE?: string; VtoCAE?: string;
  detalle?: LegacyLine[]; imputaciones?: LegacyLink[]; pagosDirectos?: LegacyPayment[];
};

function db() {
  return Sale.db.db!;
}

function legacyPaymentLabel(code: string) {
  return receiptLabels[code] ?? code;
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
  async list(business: string, from: string, to: string, page: number, limit: number) {
    const owner = new Types.ObjectId(business);
    const { start, end } = salesHistoryRange(from, to);
    const native = { businessId: owner, source: { $ne: 'dsi' }, status: { $ne: 'cancelled' }, createdAt: { $gte: start, $lte: end } };
    const legacy = { businessId: owner, source: 'dsi', Fecha: { $gte: from, $lte: to } };
    const skip = (page - 1) * limit;
    const prefix = skip + limit;
    const [keys, nativeCount, legacyCount] = await Promise.all([
      Sale.aggregate([
        { $match: { businessId: owner, $or: [
          { source: 'dsi', Fecha: { $gte: from, $lte: to } },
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
      db().collection('sales').countDocuments(legacy),
    ]);

    const [currentRows, importedRows] = await Promise.all([
      salesService.listSales(business, limit, keys.filter(key => !key.migrated).map(key => key._id)),
      db().collection<LegacySale>('sales').find({ businessId: owner, source: 'dsi', _id: { $in: keys.filter(key => key.migrated).map(key => key._id) } }).toArray(),
    ]);
    const refs = await resolveLegacyReferences(owner, importedRows);
    const currentMap = new Map(currentRows.map(row => [row.id, row]));
    const importedMap = new Map(importedRows.map(row => [String(row._id), mapLegacySale(row, refs)]));
    const items = keys.map(key => (key.migrated ? importedMap : currentMap).get(String(key._id))).filter(Boolean);
    return { items, total: nativeCount + legacyCount };
  },

  async getLegacy(business: string, id: number) {
    const businessId = new Types.ObjectId(business);
    const raw = await db().collection<LegacySale>('sales').findOne({ businessId, source: 'dsi', IdMovimiento: id });
    if (!raw) throw new AppError('Comprobante no encontrado', 404);
    const lines = raw.detalle ?? [];
    const [refs, products] = await Promise.all([
      resolveLegacyReferences(businessId, [raw]),
      db().collection('products').find({ businessId, dsiId: { $in: lines.map(line => Number(line.CodArticulo)).filter(Number.isFinite) } }, {
        projection: { dsiId: 1, name: 1 },
      }).toArray(),
    ]);
    const names = new Map(products.map(row => [String(row.dsiId), String(row.name)]));
    return {
      ...mapLegacySale(raw, refs),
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
};
