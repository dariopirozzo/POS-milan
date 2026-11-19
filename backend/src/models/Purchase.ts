import { Schema, model, Document, Types } from 'mongoose';

export interface IPurchase extends Document {
  businessId: Types.ObjectId;
  supplier: string;
  total: number;
  createdAt: Date;
  updatedAt: Date;
}

const purchaseSchema = new Schema<IPurchase>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    supplier: { type: String, required: true, trim: true },
    total: { type: Number, required: true, min: 0 },
  },
  {
    timestamps: true,
  }
);

purchaseSchema.index({ businessId: 1, createdAt: -1 });

export const Purchase = model<IPurchase>('Purchase', purchaseSchema);
