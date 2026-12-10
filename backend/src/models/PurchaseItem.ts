import { Schema, model, Document, Types } from 'mongoose';

export interface IPurchaseItem extends Document {
  purchaseId: Types.ObjectId;
  productId: Types.ObjectId;
  productCode?: string;
  productName?: string;
  quantity: number;
  cost: number;
  createdAt: Date;
  updatedAt: Date;
}

const purchaseItemSchema = new Schema<IPurchaseItem>(
  {
    purchaseId: { type: Schema.Types.ObjectId, ref: 'Purchase', required: true, index: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required() { return !this.productCode; }, index: true },
    productCode: { type: String, trim: true },
    productName: { type: String, trim: true },
    quantity: { type: Number, required: true, min: 1 },
    cost: { type: Number, required: true, min: 0 },
  },
  {
    timestamps: true,
  }
);

purchaseItemSchema.index({ productId: 1, createdAt: -1 });

export const PurchaseItem = model<IPurchaseItem>('PurchaseItem', purchaseItemSchema);
