import { Router } from 'express';
import { z } from 'zod';
import { createPurchase } from '../controllers/purchases.controller';
import { authMiddleware } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validate.middleware';
import { Purchase } from '../models/Purchase';
import { PurchaseItem } from '../models/PurchaseItem';
import { Types } from 'mongoose';
import { asyncHandler } from '../utils/asyncHandler';
import { AppError } from '../utils/appError';
import { Supplier } from '../models/Supplier';
import { createPaymentOrder, getPaymentOrders } from '../services/payment-orders.service';
import { PaymentOrder } from '../models/PaymentOrder';
import { PurchaseDraft } from '../models/PurchaseDraft';
import { Product } from '../models/Product';
import { purchasesService } from '../services/purchases.service';

const router = Router();

const objectId = z.string().regex(/^[a-fA-F0-9]{24}$/);
const purchaseFields = z.object({
    supplier: z.string().trim().min(2).optional(),
    supplierId: objectId.optional(),
    notes: z.string().trim().max(2000).optional(),
    invoiceNumber: z.string().trim().min(1).max(100),
    items: z
      .array(
        z.object({
          productId: objectId,
          quantity: z.number().int().positive().safe(),
          cost: z.number().finite().min(0).optional(),
          profitPercentage: z.number().int().min(-100).optional(),
        })
      )
      .min(1).max(200),
  });
const purchaseBody = purchaseFields.refine(body => body.supplier || body.supplierId, 'Seleccioná un proveedor');
const updatePurchaseBody = purchaseFields.omit({ supplier: true }).extend({
  invoiceNumber: purchaseFields.shape.invoiceNumber.optional(),
  version: z.number().int().nonnegative().safe(),
});

const createPurchaseSchema = z.object({
  body: purchaseBody,
  params: z.object({}),
  query: z.object({}),
});

router.use(authMiddleware);
const draftNumberText = z.union([z.string().max(100), z.number().finite()]).transform(String);
const draftItemSchema = z.object({
  productId: z.string().regex(/^[a-fA-F0-9]{24}$/),
  quantity: z.number().int().positive().safe(),
  cost: draftNumberText,
  profitPercentage: draftNumberText.optional(),
});
const draftBody = z.object({ supplierId: z.string().regex(/^[a-fA-F0-9]{24}$/).optional(), supplier: z.string().max(200).default(''), invoiceNumber: z.string().max(100).default(''), notes: z.string().max(2000).default(''), items: z.array(draftItemSchema).max(200) });
router.get('/drafts', asyncHandler(async (req, res) => {
  if (!req.user?.businessId) throw new AppError('Unauthorized', 401);
  const drafts = await PurchaseDraft.find({ businessId: req.user.businessId }).sort({ updatedAt: -1 }).lean();
  const ids = [...new Set(drafts.flatMap(draft => draft.items.map(item => String(item.productId))))];
  const products = await Product.find({ businessId: req.user.businessId, _id: { $in: ids } }).select(req.user.role === 'employee' ? 'name barcode price cost' : 'name barcode price cost profitPercentage').lean();
  const productMap = new Map(products.map(product => [String(product._id), product]));
  res.json({ items: drafts.map(draft => ({ id: String(draft._id), supplierId: draft.supplierId ? String(draft.supplierId) : undefined, supplier: draft.supplier, invoiceNumber: draft.invoiceNumber, notes: draft.notes, items: draft.items.map(item => ({ ...item, profitPercentage: req.user?.role === 'admin' ? item.profitPercentage : undefined, productId: String(item.productId), product: productMap.get(String(item.productId)) })), createdAt: draft.createdAt, updatedAt: draft.updatedAt })) });
}));
router.put('/drafts/:id?', asyncHandler(async (req, res) => {
  if (!req.user?.businessId) throw new AppError('Unauthorized', 401);
  const parsed = draftBody.safeParse(req.body); if (!parsed.success) throw new AppError('Borrador inválido', 400);
  if (req.params.id && !Types.ObjectId.isValid(req.params.id)) throw new AppError('Identificador inválido', 400);
  const values = parsed.data;
  if (values.supplierId && !await Supplier.exists({ _id: values.supplierId, businessId: req.user.businessId })) throw new AppError('Proveedor no encontrado', 404);
  const ids = values.items.map(item => item.productId);
  if (await Product.countDocuments({ businessId: req.user.businessId, _id: { $in: ids } }) !== new Set(ids).size) throw new AppError('Hay productos que no existen', 400);
  const draft = req.params.id
    ? await PurchaseDraft.findOneAndUpdate(
        { _id: req.params.id, businessId: req.user.businessId },
        { $set: values, ...(values.supplierId ? {} : { $unset: { supplierId: 1 } }) },
        { new: true, runValidators: true },
      )
    : await PurchaseDraft.create({ ...values, businessId: req.user.businessId });
  if (!draft) throw new AppError('Borrador no encontrado', 404);
  res.json({ id: String(draft._id), updatedAt: draft.updatedAt });
}));
router.post('/drafts/:id/complete', validate(createPurchaseSchema.extend({
  params: z.object({ id: z.string().regex(/^[a-fA-F0-9]{24}$/) }),
})), asyncHandler(async (req, res) => {
  if (!req.user?.businessId) throw new AppError('Unauthorized', 401);
  const result = await purchasesService.createPurchase(req.user.businessId, purchaseBody.parse(req.body), req.params.id);
  res.status(201).json(result);
}));
router.delete('/drafts/:id', asyncHandler(async (req, res) => {
  if (!req.user?.businessId) throw new AppError('Unauthorized', 401);
  const result = await PurchaseDraft.deleteOne({ _id: req.params.id, businessId: req.user.businessId });
  if (!result.deletedCount) throw new AppError('Borrador no encontrado', 404);
  res.status(204).end();
}));
router.get('/', validate(z.object({
  body: z.object({}), params: z.object({}),
  query: z.object({ source: z.enum(['local', 'dsi']).optional(), page: z.string().regex(/^[1-9]\d{0,5}$/).optional() }),
})), asyncHandler(async (req, res) => {
  if (!req.user?.businessId) throw new AppError('Unauthorized', 401);
  const businessId = new Types.ObjectId(req.user.businessId);
  const page = Number(req.query.page || 1);
  const limit = 25;
  if (!req.query.source && req.user.role === 'admin') {
    const filter = { businessId, source: { $ne: 'dsi' } };
    const [rows, localCount, historicalCount] = await Promise.all([
      Purchase.aggregate([
        { $match: filter },
        { $project: {
          order: { $dateToString: { date: '$createdAt', timezone: 'America/Argentina/Buenos_Aires' } },
          date: '$createdAt', supplier: 1, total: 1, purchaseNumber: 1, invoiceNumber: 1, source: { $literal: 'local' },
        } },
        { $unionWith: { coll: 'purchases', pipeline: [
          { $match: { businessId, source: 'dsi', Tipo: 'F' } },
          { $project: {
            order: { $concat: ['$Fecha', { $substrBytes: [{ $ifNull: ['$FechaAlta', '0000-00-00T00:00:00'] }, 10, 9] }, '.000'] },
            date: '$Fecha', supplierDsiId: '$IdEntidad', total: '$ImpTotal',
            document: '$comprobante', number: '$Numero', cancelled: { $ifNull: ['$FechaBaja', false] },
            movementId: '$IdMovimiento', kind: '$Tipo', source: { $literal: 'dsi' },
          } },
        ] } },
        { $sort: { order: -1, source: 1, _id: -1 } },
        { $skip: (page - 1) * limit },
        { $limit: limit },
      ]),
      Purchase.countDocuments(filter),
      Purchase.countDocuments({ businessId, source: 'dsi', Tipo: 'F' }),
    ]);
    const suppliers = await Supplier.find({ businessId, dsiId: { $in: rows.filter(row => row.source === 'dsi').map(row => row.supplierDsiId) } }).select('dsiId name').lean();
    const names = new Map(suppliers.map(supplier => [supplier.dsiId, supplier.name]));
    const statuses = await Promise.all(rows.map(async row => {
      if (row.cancelled) return null;
      const purchaseId = String(row.source === 'dsi' ? row.movementId : row._id);
      try {
        const orders = await getPaymentOrders(businessId, row.source, purchaseId);
        return orders.length > 0;
      } catch (error) {
        if (error instanceof AppError && error.statusCode === 409) return null;
        throw error;
      }
    }));
    res.json({
      items: rows.map((row, index) => ({
        id: row.source === 'dsi' ? String(row.movementId) : String(row._id),
        source: row.source, date: row.date,
        supplier: row.source === 'dsi' ? names.get(row.supplierDsiId) ?? `Proveedor #${row.supplierDsiId}` : row.supplier,
        document: row.document ?? (row.source === 'local' ? 'Factura de compra' : undefined),
        number: row.number ?? row.invoiceNumber ?? (row.purchaseNumber ? String(row.purchaseNumber).padStart(4, '0') : undefined),
        hasPaymentOrder: statuses[index],
        total: row.total, cancelled: Boolean(row.cancelled), kind: row.kind,
      })),
      total: localCount + historicalCount, page,
    });
    return;
  }
  if (req.query.source === 'dsi') {
    const collection = Purchase.db.db!.collection('purchases');
    const filter = { businessId, source: 'dsi', Tipo: 'F' };
    const [items, total] = await Promise.all([
      collection.find(filter, { projection: { detalle: 0, pagos: 0, imputaciones: 0 } }).sort({ Fecha: -1, IdMovimiento: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
      collection.countDocuments(filter),
    ]);
    const suppliers = await Supplier.find({ businessId, dsiId: { $in: items.map(item => item.IdEntidad) } }).select('dsiId name').lean();
    const names = new Map(suppliers.map(item => [item.dsiId, item.name]));
    res.json({ items: items.map(item => ({ id: String(item.IdMovimiento), source: 'dsi', kind: item.Tipo, date: item.Fecha, supplier: names.get(item.IdEntidad) ?? `Proveedor #${item.IdEntidad}`, document: item.comprobante, number: item.Numero, total: item.ImpTotal, cancelled: Boolean(item.FechaBaja) })), total, page });
    return;
  }
  const filter = { businessId, source: { $ne: 'dsi' } };
  const [items, total] = await Promise.all([
    Purchase.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Purchase.countDocuments(filter),
  ]);
  const orderedIds = await PaymentOrder.distinct('purchaseId', {
    businessId, source: 'local', dsiCancelled: { $ne: true }, purchaseId: { $in: items.map(item => String(item._id)) },
  });
  const hasOrder = new Set(orderedIds);
  res.json({
    items: items.map(item => ({
      id: String(item._id),
      source: 'local', hasPaymentOrder: hasOrder.has(String(item._id)),
      date: item.createdAt,
      supplier: item.supplier,
      number: item.invoiceNumber ?? (item.purchaseNumber ? String(item.purchaseNumber).padStart(4, '0') : undefined),
      total: item.total,
    })),
    total,
    page,
  });
}));
router.get('/:id', validate(z.object({
  body: z.object({}), params: z.object({ id: z.string().regex(/^[a-fA-F0-9]{24}$|^\d{1,10}$/) }),
  query: z.object({ source: z.enum(['local', 'dsi']) }),
})), asyncHandler(async (req, res) => {
  if (!req.user?.businessId) throw new AppError('Unauthorized', 401);
  const businessId = new Types.ObjectId(req.user.businessId);
  if (req.query.source === 'dsi') {
    if (!/^\d{1,10}$/.test(req.params.id)) throw new AppError('Identificador inválido', 400);
    const item = await Purchase.db.db!.collection('purchases').findOne({ businessId, source: 'dsi', IdMovimiento: Number(req.params.id) }, { projection: { signature: 0, businessId: 0 } });
    if (!item) throw new AppError('Comprobante no encontrado', 404);
    const supplier = item.IdEntidad != null
      ? await Supplier.findOne({ businessId, dsiId: item.IdEntidad }).select('name address phone email documentNumber legacyDsi').lean()
      : null;
    const legacySupplier = supplier?.legacyDsi ?? null;
    const lines: Array<{ CodArticulo?: string; Descripcion?: string }> = item.detalle ?? [];
    const codes = [...new Set(lines.filter(line => !line.Descripcion?.trim())
      .map(line => line.CodArticulo).filter((code): code is string => Boolean(code)))];
    const products = codes.length
      ? await Product.collection.find(
        { businessId, dsiId: { $in: codes.map(Number).filter(Number.isFinite) } }, { projection: { dsiId: 1, name: 1 } },
      ).toArray()
      : [];
    const productNames = new Map(products
      .filter(product => typeof product.name === 'string' && product.name.trim())
      .map(product => [String(product.dsiId), product.name.trim()]));
    const paymentOrders = await getPaymentOrders(businessId, 'dsi', req.params.id);
    res.json({
      ...item,
      paymentOrders,
      detalle: lines.map(line => ({
        ...line,
        Descripcion: line.Descripcion?.trim() || productNames.get(String(Number(line.CodArticulo))),
      })),
      supplierDetails: supplier ?? (legacySupplier ? {
        name: legacySupplier.Nombre,
        address: legacySupplier.Domicilio,
        phone: legacySupplier.Telefono,
        email: legacySupplier.Email,
        documentNumber: legacySupplier.CUIT,
      } : { name: `Proveedor #${item.IdEntidad}` }),
    });
    return;
  }
  if (!Types.ObjectId.isValid(req.params.id) || req.params.id.length !== 24) throw new AppError('Identificador inválido', 400);
  const purchase = await Purchase.findOne({ _id: req.params.id, businessId, source: { $ne: 'dsi' } }).lean();
  if (!purchase) throw new AppError('Compra no encontrada', 404);
  const [items, supplierDetails, paymentOrders] = await Promise.all([
    PurchaseItem.find({ purchaseId: purchase._id }).populate({
      path: 'productId',
      select: 'name barcode',
      match: { businessId },
      transform: (product, id) => product ?? { _id: id },
    }).sort({ _id: 1 }).lean(),
    purchase.supplierId
      ? Supplier.findOne({ _id: purchase.supplierId, businessId }).select('name address phone email documentNumber').lean()
      : null,
    getPaymentOrders(businessId, 'local', req.params.id),
  ]);
  res.json({ purchase, items, supplierDetails, paymentOrders });
}));
router.put('/:id', validate(z.object({
  body: updatePurchaseBody,
  params: z.object({ id: objectId }),
  query: z.object({ source: z.literal('local').optional() }),
})), asyncHandler(async (req, res) => {
  if (!req.user?.businessId) throw new AppError('Unauthorized', 401);
  res.json(await purchasesService.updatePurchase(req.user.businessId, req.params.id, updatePurchaseBody.parse(req.body)));
}));
router.post('/:id/payment-order', validate(z.object({
  body: z.object({}), params: z.object({ id: z.string().regex(/^[a-fA-F0-9]{24}$|^\d{1,10}$/) }),
  query: z.object({ source: z.enum(['local', 'dsi']) }),
})), asyncHandler(async (req, res) => {
  if (!req.user?.businessId) throw new AppError('Unauthorized', 401);
  const source = req.query.source as 'local' | 'dsi';
  const id = req.params.id;
  if ((source === 'local' && !/^[a-fA-F0-9]{24}$/.test(id)) ||
      (source === 'dsi' && !/^\d{1,10}$/.test(id))) throw new AppError('Identificador inválido', 400);
  res.json(await createPaymentOrder(new Types.ObjectId(req.user.businessId), source, source === 'local' ? id.toLowerCase() : String(Number(id))));
}));
router.post('/', validate(createPurchaseSchema), createPurchase);

export const purchasesRoutes = router;
