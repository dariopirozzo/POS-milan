import { Schema, model, Document, Types } from 'mongoose';

export interface IPurchase extends Document {
  businessId: Types.ObjectId;
  source?: 'milan' | 'dsi';
  dsiMovementId?: number;
  legacyDsi?: Record<string, unknown>;
  supplier: string;
  supplierId?: Types.ObjectId;
  purchaseNumber?: number;
  invoiceNumber?: string;
  notes?: string;
  total: number;
  createdAt: Date;
  updatedAt: Date;
}

const purchaseSchema = new Schema<IPurchase>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    source: { type: String, enum: ['milan', 'dsi'], default: 'milan', index: true },
    dsiMovementId: { type: Number, index: true },
    legacyDsi: { type: Schema.Types.Mixed },
    supplier: { type: String, required: true, trim: true },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', index: true },
    purchaseNumber: { type: Number, min: 1 },
    invoiceNumber: { type: String, trim: true },
    notes: { type: String, trim: true },
    total: { type: Number, required: true, min: 0 },
  },
  {
    timestamps: true,
  }
);

purchaseSchema.index({ businessId: 1, createdAt: -1 });

export const Purchase = model<IPurchase>('Purchase', purchaseSchema);
