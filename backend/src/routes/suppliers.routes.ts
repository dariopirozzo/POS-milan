import { Router } from 'express';
import { z } from 'zod';
import { Types } from 'mongoose';
import { Supplier } from '../models/Supplier';
import { Purchase } from '../models/Purchase';
import { PaymentOrder } from '../models/PaymentOrder';
import { authMiddleware } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validate.middleware';
import { asyncHandler } from '../utils/asyncHandler';
import { AppError } from '../utils/appError';
import { formatPaymentOrder, getPaymentOrders } from '../services/payment-orders.service';

const router = Router();
const fields = z.object({
  name: z.string().trim().min(2).max(200),
  email: z.union([z.string().trim().email(), z.literal('')]).optional(),
  phone: z.string().trim().max(100).optional(),
  documentNumber: z.string().trim().max(100).optional(),
  address: z.string().trim().max(300).optional(),
  notes: z.string().trim().max(2000).optional(),
  inactive: z.boolean().optional(),
});
const id = z.string().regex(/^[a-fA-F0-9]{24}$/);
const empty = z.object({});
const owner = (businessId?: string) => {
  if (!businessId) throw new AppError('Unauthorized', 401);
  return businessId;
};

router.use(authMiddleware);
router.get('/', validate(z.object({ body: empty, params: empty, query: empty })), asyncHandler(async (req, res) => {
  const suppliers = await Supplier.find({ businessId: owner(req.user?.businessId) }).select(req.user?.role === 'employee' ? 'name email phone address documentNumber notes inactive' : '').sort({ name: 1 }).lean();
  res.json(suppliers.map(({ _id, ...supplier }) => ({ ...supplier, id: String(_id) })));
}));
router.post('/', validate(z.object({ body: fields, params: empty, query: empty })), asyncHandler(async (req, res) => {
  const supplier = await Supplier.create({ ...fields.parse(req.body), businessId: owner(req.user?.businessId) });
  res.status(201).json({ ...supplier.toObject(), id: String(supplier._id) });
}));
router.put('/:id', validate(z.object({ body: fields, params: z.object({ id }), query: empty })), asyncHandler(async (req, res) => {
  const supplier = await Supplier.findOneAndUpdate(
    { _id: req.params.id, businessId: owner(req.user?.businessId) },
    { $set: fields.parse(req.body) }, { new: true, runValidators: true },
  );
  if (!supplier) throw new AppError('Proveedor no encontrado', 404);
  res.json({ ...supplier.toObject(), id: String(supplier._id) });
}));

router.get('/:id/purchases', validate(z.object({ body: empty, params: z.object({ id }), query: empty })), asyncHandler(async (req, res) => {
  const businessId = new Types.ObjectId(owner(req.user?.businessId));
  const supplier = await Supplier.findOne({ _id: req.params.id, businessId }).lean();
  if (!supplier) throw new AppError('Proveedor no encontrado', 404);
  const limit = 200;
  const [local, historical] = await Promise.all([
    Purchase.find({ businessId, $or: [{ supplierId: supplier._id }, { supplierId: { $exists: false }, supplier: supplier.name }] }).sort({ createdAt: -1 }).limit(limit).lean(),
    req.user?.role === 'admin' && typeof supplier.dsiId === 'number'
      ? Purchase.db.db!.collection('purchases').find(
          { businessId, source: 'dsi', IdEntidad: supplier.dsiId, Tipo: 'F' },
          { projection: { Fecha: 1, IdMovimiento: 1, comprobante: 1, Numero: 1, ImpTotal: 1, FechaBaja: 1, imputaciones: 1 } },
        ).sort({ Fecha: -1, IdMovimiento: -1 }).limit(limit).toArray()
      : [],
  ]);
  const purchases = [
    ...local.map(item => ({
      id: String(item._id), source: 'local' as const, date: item.createdAt.toISOString(), supplier: supplier.name,
      document: 'Factura de compra', number: item.invoiceNumber ?? (item.purchaseNumber ? String(item.purchaseNumber).padStart(4, '0') : undefined),
      total: item.total, cancelled: false,
    })),
    ...historical.map(item => ({
      id: String(item.IdMovimiento), source: 'dsi' as const, date: String(item.Fecha), supplier: supplier.name,
      document: item.comprobante, number: item.Numero, total: item.ImpTotal, cancelled: Boolean(item.FechaBaja), kind: 'F',
    })),
  ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit);
  const orders = await PaymentOrder.find({
    businessId,
    dsiCancelled: { $ne: true },
    $or: (['local', 'dsi'] as const).map(source => ({
      source, purchaseId: { $in: purchases.filter(purchase => purchase.source === source).map(purchase => purchase.id) },
    })),
  }).sort({ dsiMovementId: 1, _id: 1 }).lean();
  const byPurchase = new Map<string, ReturnType<typeof formatPaymentOrder>[]>();
  for (const order of orders) {
    const key = `${order.source}:${order.purchaseId}`;
    const group = byPurchase.get(key) ?? [];
    group.push(formatPaymentOrder(order));
    byPurchase.set(key, group);
  }
  const legacyIds = new Set(historical.filter(item => item.imputaciones?.length).map(item => String(item.IdMovimiento)));
  const items = await Promise.all(purchases.map(async purchase => {
    let paymentOrders = byPurchase.get(`${purchase.source}:${purchase.id}`) ?? [];
    if (purchase.source === 'dsi' && legacyIds.has(purchase.id)) {
      try {
        paymentOrders = await getPaymentOrders(businessId, 'dsi', purchase.id);
      } catch (error) {
        if (!(error instanceof AppError && error.statusCode === 409)) throw error;
        return { ...purchase, paymentOrders: null };
      }
    }
    return { ...purchase, paymentOrders };
  }));
  res.json({ items });
}));

export const suppliersRoutes = router;
