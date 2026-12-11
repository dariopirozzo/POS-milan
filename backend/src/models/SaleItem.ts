import type { VatTreatment } from '../models/Product';
import { Schema, model, Document, Types } from 'mongoose';

export interface ISaleItem extends Document {
  saleId: Types.ObjectId;
  productId: Types.ObjectId;
  productCode?: string;
  productName?: string;
  quantity: number;
  stockDeducted?: number;
  stockAfterSale?: number;
  price: number;
  lineNumber?: number;
  unitNet?: number;
  net?: number;
  internalTax?: number;
  historicalDescription?: string;
  vatTreatment?: VatTreatment | null;
  createdAt: Date;
  updatedAt: Date;
}

const saleItemSchema = new Schema<ISaleItem>(
  {
    saleId: { type: Schema.Types.ObjectId, ref: 'Sale', required: true, index: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required() { return !this.productCode; }, index: true },
    productCode: { type: String, trim: true },
    productName: { type: String, trim: true },
    quantity: { type: Number, required: true, min: 1 },
    stockDeducted: { type: Number, min: 0 },
    stockAfterSale: Number,
    price: { type: Number, required: true, min: 0 },
    vatTreatment: Schema.Types.Mixed,
    lineNumber: Number,
    unitNet: Number,
    net: Number,
    internalTax: Number,
    historicalDescription: String,
  },
  {
    timestamps: true,
  }
);

saleItemSchema.index({ productId: 1, createdAt: -1 });

export const SaleItem = model<ISaleItem>('SaleItem', saleItemSchema);
