import { Types } from 'mongoose';
import { CashRegisterSession } from '../models/CashRegisterSession';
import { AppError } from '../utils/appError';
import { roundAmount } from '../utils/sales';
import { salesHistoryRange } from './sales-history.service';

type ArchivedShift = {
  businessId: Types.ObjectId;
  Id: number; Usuario: string; Apertura: string; Cierre?: string | null;
  AperturaCaja: number; CierreCaja?: number | null;
};

const dateValue = (value: string) => new Date(value + '-03:00').toISOString();

const archiveShift = (shift: ArchivedShift) => ({
  id: `turno-${shift.Id}`,
  number: shift.Id,
  historical: true as const,
  openedAt: dateValue(shift.Apertura),
  closedAt: shift.Cierre ? dateValue(shift.Cierre) : null,
  openingCash: shift.AperturaCaja,
  actualCash: shift.Cierre ? shift.CierreCaja ?? null : null,
  operator: shift.Usuario,
});

const paymentLabels: Record<string, string> = {
  EFE: 'Efectivo', DEP: 'Depósito', TAR: 'Tarjeta', BON: 'Bonificación', RSU: 'Resumen', COM: 'Compensación',
};

const archivedReceiptPaymentStages = [
  { $unwind: '$pagos' },
  { $match: { 'pagos.Anulado': { $nin: [true, 1] } } },
  { $group: { _id: '$pagos.Tipo', amount: { $sum: '$pagos.Importe' } } },
  { $sort: { _id: 1 } },
];

function mapArchivedPayments(rows: Array<{ _id: string; amount: number }>) {
  return rows.map(row => ({ code: row._id, label: paymentLabels[row._id] ?? String(row._id), amount: roundAmount(row.amount) }));
}

export async function listCashHistory(businessId: string, from: string, to: string, page: number, limit = 15) {
  const { start, end } = salesHistoryRange(from, to);
  const owner = new Types.ObjectId(businessId);
  const db = CashRegisterSession.db.db!;
  const nativeFilter = { businessId: owner, source: { $ne: 'dsi' }, status: 'closed', closedAt: { $gte: start, $lte: end } };
  const low = from + 'T00:00:00';
  const high = to + 'T23:59:59.999';
  const legacyFilter = {
    businessId: owner,
    $or: [{ Cierre: { $gte: low, $lte: high } }, { Cierre: null, Apertura: { $gte: low, $lte: high } }],
  };

  const [current, legacy] = await Promise.all([
    CashRegisterSession.find(nativeFilter).select('openedAt closedAt openingCash salesTotal actualCash paymentTotals supplierPaymentTotals').lean(),
    db.collection<ArchivedShift>('cashregistersessions').find({ ...legacyFilter, source: 'dsi' }).toArray(),
  ]);
  const rows = [
    ...current.map(row => ({
      id: String(row._id), historical: false as const,
      openedAt: row.openedAt.toISOString(), closedAt: row.closedAt?.toISOString() ?? null,
      openingCash: row.openingCash, actualCash: row.actualCash ?? null,
      salesTotal: row.salesTotal, paymentTotals: row.paymentTotals, supplierPaymentTotals: row.supplierPaymentTotals,
    })),
    ...legacy.map(archiveShift),
  ].sort((a, b) => (b.closedAt ?? b.openedAt).localeCompare(a.closedAt ?? a.openedAt) || b.id.localeCompare(a.id));

  return { items: rows.slice((page - 1) * limit, page * limit), total: rows.length };
}

export async function getHistoricalShift(businessId: string, id: number) {
  const shift = await CashRegisterSession.db.db!.collection<ArchivedShift>('cashregistersessions').findOne({
    businessId: new Types.ObjectId(businessId), source: 'dsi', Id: id,
  });
  if (!shift) throw new AppError('Turno no encontrado', 404);
  const db = CashRegisterSession.db.db!;
  const shifts = await db.collection<ArchivedShift>('cashregistersessions').find({
    businessId: shift.businessId, source: 'dsi', Usuario: shift.Usuario,
  }).sort({ Apertura: 1, Id: 1 }).toArray();

  // Use half-open intervals so a receipt at a shared boundary belongs to the new shift.
  const intervals = shifts.map((row, index) => ({
    id: row.Id,
    start: row.Apertura,
    end: row.Cierre ?? shifts[index + 1]?.Apertura,
  }));
  const interval = intervals.find(row => row.id === shift.Id)!;
  const ambiguous = intervals.filter(row => row.id !== shift.Id &&
    (!interval.end || row.start < interval.end) && (!row.end || row.end > interval.start));
  const paymentRows = await db.collection('receipts').aggregate<{ _id: string; amount: number }>([
    { $match: {
      businessId: shift.businessId, source: 'dsi', UserAlta: shift.Usuario, FechaBaja: null,
      FechaAlta: { $gte: interval.start, ...(interval.end ? { $lt: interval.end } : {}) },
      ...(ambiguous.length ? { $nor: ambiguous.map(row => ({
        FechaAlta: { $gte: row.start, ...(row.end ? { $lt: row.end } : {}) },
      })) } : {}),
    } },
    ...archivedReceiptPaymentStages,
  ]).toArray();

  return { ...archiveShift(shift), payments: mapArchivedPayments(paymentRows) };
}

export async function summarizeHistoricalCash(businessId: Types.ObjectId, from: string, to: string) {
  const db = CashRegisterSession.db.db!;
  const low = from + 'T00:00:00';
  const high = to + 'T23:59:59.999';
  const opening = { $and: [{ $gte: ['$Apertura', low] }, { $lte: ['$Apertura', high] }] };
  const closure = { $and: [{ $gte: ['$Cierre', low] }, { $lte: ['$Cierre', high] }, { $isNumber: '$CierreCaja' }] };
  const date = { $gte: from, $lte: to };
  const isOrder = { $and: [{ $eq: ['$Tipo', 'F'] }, { $eq: ['$Letra', 'X'] }] };
  const identifiedOrder = { $and: [isOrder, { $gt: ['$IdEntidad', 0] }] };
  const [shifts, sales, payments, orderSeries] = await Promise.all([
    db.collection('cashregistersessions').aggregate([
      { $match: { businessId, source: 'dsi', $or: [{ Apertura: { $gte: low, $lte: high } }, { Cierre: { $gte: low, $lte: high } }] } },
      { $group: { _id: null, openingTotal: { $sum: { $cond: [opening, '$AperturaCaja', 0] } },
        closedTotal: { $sum: { $cond: [closure, '$CierreCaja', 0] } },
        closedCount: { $sum: { $cond: [closure, 1, 0] } },
      } },
    ]).next(),
    db.collection('sales').aggregate([
      { $match: { businessId, source: 'dsi', Fecha: date, FechaBaja: null } },
      { $group: { _id: null, salesTotal: { $sum: { $multiply: ['$ImpTotal', '$Signo'] } },
        salesCount: { $sum: { $cond: [{ $eq: ['$Tipo', 'F'] }, 1, 0] } },
        orderCount: { $sum: { $cond: [isOrder, 1, 0] } },
        orderTotal: { $sum: { $cond: [isOrder, '$ImpTotal', 0] } },
        identifiedOrderCount: { $sum: { $cond: [identifiedOrder, 1, 0] } },
        identifiedOrderTotal: { $sum: { $cond: [identifiedOrder, '$ImpTotal', 0] } },
      } },
    ]).next(),
    db.collection('receipts').aggregate<{ _id: string; amount: number }>([
      { $match: { businessId, source: 'dsi', Fecha: date, FechaBaja: null } },
      ...archivedReceiptPaymentStages,
    ]).toArray(),
    db.collection('sales').aggregate([
      { $match: { businessId, source: 'dsi', Fecha: date, FechaBaja: null, Tipo: 'F', Letra: 'X' } },
      { $group: {
        _id: { $cond: [
          { $regexMatch: { input: { $ifNull: ['$Numero', ''] }, regex: /^\d{12}$/ } },
          { $substrBytes: ['$Numero', 0, 4] }, null,
        ] }, count: { $sum: 1 }, total: { $sum: '$ImpTotal' },
        withCustomer: { $sum: { $cond: [{ $gt: ['$IdEntidad', 0] }, 1, 0] } },
      } },
      { $sort: { _id: 1 } },
    ]).toArray(),
  ]);
  return {
    openingTotal: roundAmount(shifts?.openingTotal ?? 0),
    closedTotal: roundAmount(shifts?.closedTotal ?? 0),
    closedCount: Number(shifts?.closedCount ?? 0),
    salesTotal: roundAmount(sales?.salesTotal ?? 0),
    salesCount: Number(sales?.salesCount ?? 0),
    orders: { count: Number(sales?.orderCount ?? 0), total: roundAmount(sales?.orderTotal ?? 0) },
    orderSeries: orderSeries.map(row => ({ series: row._id as string | null, count: Number(row.count), total: roundAmount(row.total), withCustomer: Number(row.withCustomer) })),
    ordersWithCustomer: { count: Number(sales?.identifiedOrderCount ?? 0), total: roundAmount(sales?.identifiedOrderTotal ?? 0) },
    payments: mapArchivedPayments(payments),
  };
}
