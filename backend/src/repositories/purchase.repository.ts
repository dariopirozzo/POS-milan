import { ClientSession } from 'mongoose';
import { Purchase } from '../models/Purchase';
import { PurchaseItem } from '../models/PurchaseItem';

export class PurchaseRepository {
  async createPurchase(data: { businessId: string; supplier: string; total: number }, session: ClientSession) {
    const [purchase] = await Purchase.create(
      [
        {
          businessId: data.businessId,
          supplier: data.supplier,
          total: data.total,
        },
      ],
      { session }
    );

    return purchase;
  }

  async createPurchaseItems(
    items: Array<{ purchaseId: string; productId: string; quantity: number; cost: number }>,
    session: ClientSession
  ) {
    return PurchaseItem.insertMany(items, { session });
  }
}

export const purchaseRepository = new PurchaseRepository();
