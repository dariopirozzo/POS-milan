import type { VatTreatment } from '../models/Product';
import { Schema, model, Document, Types } from 'mongoose';

export interface ISaleItem extends Document {
  saleId: Types.ObjectId;
  productId: Types.ObjectId;
  productName?: string;
  quantity: number;
  price: number;
  vatTreatment?: VatTreatment | null;
  createdAt: Date;
  updatedAt: Date;
}

const saleItemSchema = new Schema<ISaleItem>(
  {
    saleId: { type: Schema.Types.ObjectId, ref: 'Sale', required: true, index: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
    productName: { type: String, trim: true },
    quantity: { type: Number, required: true, min: 1 },
    price: { type: Number, required: true, min: 0 },
    vatTreatment: Schema.Types.Mixed,
  },
  {
    timestamps: true,
  }
);

saleItemSchema.index({ productId: 1, createdAt: -1 });

export const SaleItem = model<ISaleItem>('SaleItem', saleItemSchema);
