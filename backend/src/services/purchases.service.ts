import mongoose from 'mongoose';
import { Product } from '../models/Product';
import { StockMovement } from '../models/StockMovement';
import { purchaseRepository } from '../repositories/purchase.repository';
import { AppError } from '../utils/appError';
import { Supplier } from '../models/Supplier';

// Enable only after defining how recorded purchases should affect inventory.
const PURCHASES_UPDATE_STOCK = false;

interface CreatePurchaseInput {
  supplier?: string;
  supplierId?: string;
  notes?: string;
  invoiceNumber: string;
  items: Array<{
    productId: string;
    quantity: number;
    cost?: number;
    price?: number;
  }>;
}

export class PurchasesService {
  async createPurchase(businessId: string, input: CreatePurchaseInput) {
    const session = await mongoose.startSession();
    try {
      return await session.withTransaction(async () => {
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
          const resolvedPrice = item.price ?? product.price;
          total += resolvedCost * item.quantity;
          if (!Number.isFinite(total)) throw new AppError('El importe de la compra es inválido', 400);

          if (PURCHASES_UPDATE_STOCK) {
            await Product.updateOne(
              { _id: item.productId, businessId },
              {
                $inc: { stock: item.quantity },
                $set: { cost: resolvedCost, price: resolvedPrice },
              },
              { session }
            );
          } else if (item.price !== undefined && item.price !== product.price) {
            await Product.updateOne(
              { _id: item.productId, businessId },
              { $set: { price: resolvedPrice } },
              { session }
            );
          }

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
            price: resolvedPrice,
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

        if (PURCHASES_UPDATE_STOCK) await StockMovement.insertMany(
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
}

export const purchasesService = new PurchasesService();
