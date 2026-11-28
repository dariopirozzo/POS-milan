import { Schema, model, Document, Types } from 'mongoose';

export const VAT_RATES = [0, 2.5, 5, 10.5, 21, 27] as const;
export type VatTreatment = typeof VAT_RATES[number] | 'exempt' | 'untaxed';

export interface IProduct extends Document {
  businessId: Types.ObjectId;
  name: string;
  barcode?: string;
  alternateBarcodes?: string[];
  category?: string;
  supplier?: string;
  supplierId?: Types.ObjectId | null;
  cost: number;
  price: number;
  profitPercentage: number;
  stock: number;
  minimumStock: number;
  vatTreatment?: VatTreatment | null;
  createdAt: Date;
  updatedAt: Date;
}

const productSchema = new Schema<IProduct>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    name: { type: String, required: true, trim: true },
    barcode: { type: String, trim: true },
    alternateBarcodes: { type: [String], default: undefined },
    category: { type: String, trim: true },
    supplier: { type: String, trim: true },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', default: undefined },
    cost: { type: Number, required: true, min: 0 },
    price: { type: Number, required: true, min: 0 },
    profitPercentage: { type: Number, required: true, min: -100, validate: Number.isInteger },
    stock: { type: Number, required: true, min: 0, default: 0 },
    vatTreatment: { type: Schema.Types.Mixed, default: 21 },
    minimumStock: { type: Number, required: true, min: 0, default: 0 },
  },
  {
    timestamps: true,
  }
);

productSchema.index({ businessId: 1, name: 1 });
productSchema.index({ businessId: 1, barcode: 1 });
productSchema.index({ businessId: 1, alternateBarcodes: 1 });

export const Product = model<IProduct>('Product', productSchema);
