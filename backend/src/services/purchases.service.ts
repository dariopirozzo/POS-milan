import mongoose from 'mongoose';
import { Product } from '../models/Product';
import { StockMovement } from '../models/StockMovement';
import { purchaseRepository } from '../repositories/purchase.repository';
import { AppError } from '../utils/appError';

interface CreatePurchaseInput {
  supplier: string;
  items: Array<{
    productId: string;
    quantity: number;
    cost?: number;
  }>;
}

export class PurchasesService {
  async createPurchase(businessId: string, input: CreatePurchaseInput) {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      let total = 0;
      const purchaseItemsPayload: Array<{ productId: string; quantity: number; cost: number }> = [];

      for (const item of input.items) {
        const product = await Product.findOne({ _id: item.productId, businessId }).session(session);

        if (!product) {
          throw new AppError(`Producto no encontrado: ${item.productId}`, 404);
        }

        const resolvedCost = item.cost ?? product.cost;
        total += resolvedCost * item.quantity;

        await Product.updateOne(
          { _id: item.productId, businessId },
          {
            $inc: { stock: item.quantity },
            $set: { cost: resolvedCost },
          },
          { session }
        );

        purchaseItemsPayload.push({
          productId: item.productId,
          quantity: item.quantity,
          cost: resolvedCost,
        });
      }

      const purchase = await purchaseRepository.createPurchase(
        {
          businessId,
          supplier: input.supplier,
          total,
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

      await session.commitTransaction();

      return {
        purchase,
        items: purchaseItems,
      };
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }
}

export const purchasesService = new PurchasesService();
