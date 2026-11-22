import { createHash } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { PaymentOrder, type StoredPaymentOrder } from '../models/PaymentOrder';
import { Purchase } from '../models/Purchase';
import { SequenceCounter } from '../models/SequenceCounter';
import { Supplier } from '../models/Supplier';
import { AppError } from '../utils/appError';

type Source = 'local' | 'dsi';

function orderId(businessId: Types.ObjectId, source: Source, purchaseId: string) {
  return createHash('sha256').update(`${businessId}:${source}:${purchaseId}`).digest('hex');
}

export function formatPaymentOrder(order: StoredPaymentOrder) {
  return {
    id: order.dsiMovementId == null ? order._id : `dsi-${order.dsiMovementId}`,
    number: order.dsiNumber ?? String(order.number).padStart(12, '0'),
    date: order.dsiMovementId == null ? order.date : order.date.toISOString().slice(0, 10),
    supplier: order.supplier, purchaseDocument: order.purchaseDocument,
    purchaseNumber: order.purchaseNumber, amount: order.amount, historical: order.dsiMovementId != null,
  };
}

export async function getPaymentOrders(businessId: Types.ObjectId, source: Source, purchaseId: string) {
  const collection = Purchase.db.db!.collection('dsi_compras');
  // Read the old format first so lookups remain consistent during the migration.
  const purchase = source === 'dsi' ? await collection.findOne(
    { businessId, IdMovimiento: Number(purchaseId) },
    { projection: { imputaciones: 1, IdEntidad: 1, Numero: 1, comprobante: 1 } },
  ) : null;
  if (source === 'dsi' && !purchase) throw new AppError('Compra no encontrada', 404);
  const stored = await PaymentOrder.find({ businessId, source, purchaseId, dsiCancelled: { $ne: true } })
    .sort({ dsiMovementId: 1, _id: 1 }).lean();
  const orders = stored.map(formatPaymentOrder);
  if (!purchase) return orders;
  const links: Array<{ Tipo: string; IdImputacion: number; Importe: number }> = purchase.imputaciones ?? [];
  const linked = links.filter(link => link.Tipo === 'P');
  if (!linked.length) return orders;
  const historical = await collection.find({
    businessId, IdEntidad: purchase.IdEntidad, IdMovimiento: { $in: linked.map(link => link.IdImputacion) },
    Tipo: 'P',
  }).toArray();
  if (new Set(historical.map(item => item.IdMovimiento)).size !== new Set(linked.map(link => link.IdImputacion)).size) {
    throw new AppError('No se pudieron verificar las órdenes de pago históricas de esta factura', 409);
  }
  const supplier = await Supplier.findOne({ businessId, dsiId: purchase.IdEntidad }).select('name').lean();
  return [...orders, ...historical.filter(item =>
    !item.FechaBaja && !orders.some(order => order.id === `dsi-${item.IdMovimiento}`)
  ).map(item => ({
    id: `dsi-${item.IdMovimiento}`, number: String(item.Numero ?? item.IdMovimiento),
    date: String(item.Fecha), supplier: supplier?.name ?? `Proveedor #${purchase.IdEntidad}`,
    purchaseDocument: String(purchase.comprobante ?? 'Factura'),
    purchaseNumber: String(purchase.Numero ?? ''),
    amount: linked.filter(link => link.IdImputacion === item.IdMovimiento).reduce((sum, link) => sum + link.Importe, 0),
    historical: true,
  }))];
}

export async function createPaymentOrder(businessId: Types.ObjectId, source: Source, purchaseId: string) {
  let supplier: string;
  let supplierId: Types.ObjectId | undefined;
  let purchaseDocument: string;
  let purchaseNumber: string;
  let amount: number;
  if (source === 'local') {
    const purchase = await Purchase.findOne({ _id: purchaseId, businessId }).lean();
    if (!purchase) throw new AppError('Compra no encontrada', 404);
    supplier = purchase.supplier;
    supplierId = purchase.supplierId;
    purchaseDocument = 'Factura de compra';
    purchaseNumber = purchase.invoiceNumber || (purchase.purchaseNumber ? String(purchase.purchaseNumber).padStart(4, '0') : purchaseId);
    amount = purchase.total;
  } else {
    const purchase = await Purchase.db.db!.collection('dsi_compras').findOne({ businessId, IdMovimiento: Number(purchaseId) });
    if (!purchase) throw new AppError('Compra no encontrada', 404);
    if (purchase.Tipo !== 'F' || purchase.FechaBaja) throw new AppError('Solo se pueden generar órdenes para facturas vigentes', 400);
    const matchedSupplier = await Supplier.findOne({ businessId, dsiId: purchase.IdEntidad }).lean();
    if (!matchedSupplier) throw new AppError('No se encontró el proveedor de esta factura', 400);
    supplier = matchedSupplier.name;
    supplierId = matchedSupplier._id;
    purchaseDocument = String(purchase.comprobante || 'Factura');
    purchaseNumber = String(purchase.Numero || purchaseId);
    amount = purchase.ImpTotal;
  }
  const existing = await getPaymentOrders(businessId, source, purchaseId);
  if (existing.length) return existing[0];
  if (!Number.isFinite(amount) || amount <= 0) throw new AppError('El importe de la compra debe ser mayor que cero', 400);
  // Continue the imported document numbering and any orders already generated locally.
  const historical = await Purchase.db.db!.collection('dsi_compras').aggregate([
    { $match: { businessId, Tipo: 'P' } },
    { $project: { number: { $convert: { input: '$Numero', to: 'long', onError: 0, onNull: 0 } } } },
    { $group: { _id: null, max: { $max: '$number' } } },
  ]).toArray();
  const latestGenerated = await PaymentOrder.findOne({ businessId }).sort({ number: -1 }).select('number').lean();
  const minimum = Math.max(493, Number(historical[0]?.max ?? 0), latestGenerated?.number ?? 0);
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const id = orderId(businessId, source, purchaseId);
      if (await PaymentOrder.exists({ _id: id }).session(session)) return;
      await SequenceCounter.updateOne({ businessId, key: 'payment_order' }, { $max: { value: minimum } }, { upsert: true, session });
      const counter = await SequenceCounter.findOneAndUpdate(
        { businessId, key: 'payment_order' }, { $inc: { value: 1 } },
        { upsert: true, new: true, session },
      );
      await PaymentOrder.create([{
        _id: id, businessId, source, purchaseId, number: counter.value, date: new Date(),
        supplier, supplierId, purchaseDocument, purchaseNumber, amount,
      }], { session });
    });
  } catch (error) {
    if (!(error && typeof error === 'object' && 'code' in error && error.code === 11000)) throw error;
    const order = await getPaymentOrders(businessId, source, purchaseId);
    if (!order.length) throw error;
  } finally {
    await session.endSession();
  }
  const order = await getPaymentOrders(businessId, source, purchaseId);
  if (!order.length) throw new AppError('No se pudo generar la orden de pago', 500);
  return order[0];
}
