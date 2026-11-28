import { Schema, model, Document, Types } from 'mongoose';

export interface IPurchaseDraft extends Document {
  businessId: Types.ObjectId;
  supplierId?: Types.ObjectId;
  supplier: string;
  invoiceNumber: string;
  notes: string;
  items: Array<{ productId: Types.ObjectId; quantity: number; cost: string; profitPercentage: string }>;
  createdAt: Date;
  updatedAt: Date;
}

const purchaseDraftSchema = new Schema<IPurchaseDraft>({
  businessId: { type: Schema.Types.ObjectId, required: true, index: true },
  supplierId: { type: Schema.Types.ObjectId },
  supplier: { type: String, default: '' },
  invoiceNumber: { type: String, default: '' },
  notes: { type: String, default: '' },
  items: [{
    productId: { type: Schema.Types.ObjectId, required: true },
    quantity: { type: Number, min: 1, required: true },
    cost: { type: String, default: '' },
    profitPercentage: { type: String, default: '' },
  }],
}, { timestamps: true });

purchaseDraftSchema.index({ businessId:  1, updatedAt: -1 });
export const PurchaseDraft = model<IPurchaseDraft>('PurchaseDraft', purchaseDraftSchema);
