import mongoose from 'mongoose';
import { Product } from '../models/Product';
import { StockMovement } from '../models/StockMovement';
import { purchaseRepository } from '../repositories/purchase.repository';
import { AppError } from '../utils/appError';
import { Supplier } from '../models/Supplier';
import { PurchaseDraft } from '../models/PurchaseDraft';
import { Purchase } from '../models/Purchase';
import { PurchaseItem } from '../models/PurchaseItem';

interface CreatePurchaseInput {
  supplier?: string;
  supplierId?: string;
  notes?: string;
  invoiceNumber: string;
  items: Array<{
    productId: string;
    quantity: number;
    cost?: number;
    profitPercentage?: number;
  }>;
}

interface UpdatePurchaseInput extends Omit<CreatePurchaseInput, 'invoiceNumber'> {
  invoiceNumber?: string;
  version: number;
}

function getPricing(
  product: { cost: number; price: number; profitPercentage?: number },
  cost: number,
  requestedPercentage?: number,
) {
  const currentPercentage = Math.round(product.profitPercentage
    ?? (product.cost > 0 ? ((product.price - product.cost) / product.cost) * 100 : 0));
  const profitPercentage = requestedPercentage ?? currentPercentage;
  if (!Number.isInteger(profitPercentage) || profitPercentage < -100) {
    throw new AppError('El porcentaje de ganancia debe ser un entero mayor o igual a -100', 400);
  }
  const shouldReprice = cost !== product.cost || (cost > 0 && profitPercentage !== currentPercentage);
  const price = shouldReprice ? Number((cost * (1 + profitPercentage / 100)).toFixed(2)) : product.price;
  if (!Number.isFinite(price)) throw new AppError('El precio de venta es inválido', 400);
  return { cost, price, profitPercentage };
}

export class PurchasesService {
  async createPurchase(businessId: string, input: CreatePurchaseInput, draftId?: string) {
    const session = await mongoose.startSession();
    try {
      return await session.withTransaction(async () => {
        if (draftId) {
          const draft = await PurchaseDraft.deleteOne({ _id: draftId, businessId }, { session });
          if (!draft.deletedCount) throw new AppError('Borrador no encontrado', 404);
        }

        const supplier = input.supplierId
          ? await Supplier.findOne({ _id: input.supplierId, businessId, inactive: { $ne: true } }).session(session)
          : null;
        if (input.supplierId && !supplier) throw new AppError('Proveedor no encontrado o inactivo', 404);
        const supplierName = supplier?.name ?? input.supplier?.trim();
        if (!supplierName) throw new AppError('Seleccioná un proveedor', 400);
        let total = 0;
        const purchaseItemsPayload: Array<{ productId: string; quantity: number; cost: number }> = [];
        const itemDetails: Array<{ productId: string; name: string; barcode?: string; quantity: number; cost: number; price: number }> = [];

        for (const item of input.items) {
          const product = await Product.findOne({ _id: item.productId, businessId }).session(session);

          if (!product) {
            throw new AppError(`Producto no encontrado: ${item.productId}`, 404);
          }

          const resolvedCost = item.cost ?? product.cost;
          const pricing = getPricing(product, resolvedCost, item.profitPercentage);
          total += resolvedCost * item.quantity;
          if (!Number.isFinite(total)) throw new AppError('El importe de la compra es inválido', 400);

          await Product.updateOne(
            { _id: item.productId, businessId },
            {
              $inc: { stock: item.quantity },
              $set: pricing,
            },
            { session, runValidators: true }
          );

          purchaseItemsPayload.push({
            productId: item.productId,
            quantity: item.quantity,
            cost: resolvedCost,
          });
          itemDetails.push({
            productId: item.productId,
            name: product.name,
            barcode: product.barcode,
            quantity: item.quantity,
            cost: resolvedCost,
            price: pricing.price,
          });
        }

        const purchase = await purchaseRepository.createPurchase(
          {
            businessId,
            supplier: supplierName,
            supplierId: input.supplierId,
            invoiceNumber: input.invoiceNumber.trim(),
            notes: input.notes?.trim() || undefined,
            total: Number(total.toFixed(2)),
          },
          session
        );

        const purchaseItems = await purchaseRepository.createPurchaseItems(
          purchaseItemsPayload.map((item) => ({
            purchaseId: String(purchase._id),
            productId: item.productId,
            quantity: item.quantity,
            cost: item.cost,
          })),
          session
        );

        await StockMovement.insertMany(
          purchaseItemsPayload.map((item) => ({
            productId: item.productId,
            businessId,
            type: 'IN',
            quantity: item.quantity,
            reason: 'PURCHASE',
          })),
          { session }
        );

        return {
          purchase,
          items: purchaseItems,
          itemDetails,
          supplierDetails: supplier
            ? {
                name: supplier.name,
                address: supplier.address ?? '',
                phone: supplier.phone ?? '',
                email: supplier.email ?? '',
                documentNumber: supplier.documentNumber ?? '',
              }
            : { name: supplierName },
        };
      });
    } finally {
      await session.endSession();
    }
  }

  async updatePurchase(businessId: string, purchaseId: string, input: UpdatePurchaseInput) {
    const session = await mongoose.startSession();
    try {
      return await session.withTransaction(async () => {
        const purchase = await Purchase.findOne({ _id: purchaseId, businessId, source: { $ne: 'dsi' } }).session(session);
        if (!purchase) throw new AppError('Compra no encontrada', 404);
        if ((purchase.get('__v') ?? 0) !== input.version) {
          throw new AppError('La compra cambió desde que la abriste. Volvé a abrirla para editarla.', 409);
        }
        if (!input.invoiceNumber && purchase.invoiceNumber) {
          throw new AppError('Ingresá el número de factura', 400);
        }

        if (input.supplierId && input.supplierId !== String(purchase.supplierId)) {
          const supplier = await Supplier.findOne({ _id: input.supplierId, businessId, inactive: { $ne: true } }).session(session);
          if (!supplier) throw new AppError('Proveedor no encontrado o inactivo', 404);
          purchase.supplier = supplier.name;
          purchase.supplierId = supplier._id;
        }

        const previousItems = await PurchaseItem.find({ purchaseId }).session(session).lean();
        const items = input.items.map(item => ({ ...item, productId: item.productId.toLowerCase() }));
        const productIds = new Set([...previousItems.map(item => String(item.productId)), ...items.map(item => item.productId)]);
        const products = await Product.find({ _id: { $in: [...productIds] }, businessId }).session(session);
        const productsById = new Map(products.map(product => [product.id, product]));
        const lines: Array<{ purchaseId: string; productId: string; quantity: number; cost: number }> = [];
        let total = 0;

        for (const productId of productIds) {
          const product = productsById.get(productId);
          const previous = previousItems.filter(item => String(item.productId) === productId);
          const next = items.filter(item => item.productId === productId);
          const previousQuantity = previous.reduce((sum, item) => sum + item.quantity, 0);
          const nextQuantity = next.reduce((sum, item) => sum + item.quantity, 0);
          const difference = nextQuantity - previousQuantity;
          if (!Number.isSafeInteger(nextQuantity) || !Number.isSafeInteger(difference)) {
            throw new AppError('La cantidad del producto es inválida', 400);
          }

          let pricing: ReturnType<typeof getPricing> | undefined;
          for (const item of next) {
            const cost = item.cost ?? previous[0]?.cost ?? product?.cost;
            const knownCost = previous.some(line => line.cost === cost);
            if (cost === undefined || (!product && (difference > 0 || !knownCost || item.profitPercentage !== undefined))) {
              throw new AppError('Uno de los productos ya no está en el catálogo', 404);
            }
            if (product && (!knownCost || item.profitPercentage !== undefined)) {
              pricing = getPricing(pricing ?? product, cost, item.profitPercentage);
            }
            total += cost * item.quantity;
            lines.push({ purchaseId, productId, quantity: item.quantity, cost });
          }

          if (!product || (!difference && !pricing)) continue;
          if (difference < 0 && product.stock + difference < 0) {
            throw new AppError(`No hay stock suficiente para reducir la cantidad de ${product.name}`, 409);
          }
          await Product.updateOne(
            { _id: productId, businessId },
            { $inc: { stock: difference }, ...(pricing ? { $set: pricing } : {}) },
            { session, runValidators: true },
          );
          if (difference) {
            await StockMovement.create([{
              businessId, productId, type: difference > 0 ? 'IN' : 'OUT',
              quantity: Math.abs(difference), reason: 'PURCHASE',
            }], { session });
          }
        }

        if (!Number.isFinite(total)) throw new AppError('El importe de la compra es inválido', 400);
        purchase.invoiceNumber = input.invoiceNumber || undefined;
        purchase.notes = input.notes || undefined;
        purchase.total = Number(total.toFixed(2));
        purchase.increment();
        await purchase.save({ session });
        await PurchaseItem.deleteMany({ purchaseId }, { session });
        await purchaseRepository.createPurchaseItems(lines, session);
        return { purchase };
      });
    } finally {
      await session.endSession();
    }
  }
}

export const purchasesService = new PurchasesService();
