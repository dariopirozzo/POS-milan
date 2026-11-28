import { Document, Schema, Types, model } from 'mongoose';

export interface ISupplier extends Document {
  businessId: Types.ObjectId;
  name: string;
  email?: string;
  phone?: string;
  documentNumber?: string;
  address?: string;
  notes?: string;
  inactive: boolean;
  dsiId?: number;
  legacyDsi?: Record<string, unknown>;
}

const supplierSchema = new Schema<ISupplier>({
  businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
  name: { type: String, required: true, trim: true },
  email: { type: String, trim: true, lowercase: true },
  phone: { type: String, trim: true },
  documentNumber: { type: String, trim: true },
  address: { type: String, trim: true },
  notes: { type: String, trim: true },
  inactive: { type: Boolean, default: false },
  dsiId: Number,
  legacyDsi: Schema.Types.Mixed,
}, { timestamps: true });

supplierSchema.index({ businessId: 1, name: 1 });
supplierSchema.index({ businessId: 1, dsiId: 1 }, { unique: true, partialFilterExpression: { dsiId: { $type: 'number' } } });

export const Supplier = model<ISupplier>('Supplier', supplierSchema);
