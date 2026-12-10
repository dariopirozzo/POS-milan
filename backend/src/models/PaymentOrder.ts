import { Schema, model, type InferSchemaType } from 'mongoose';

const paymentOrderSchema = new Schema({
  _id: { type: String, required: true },
  businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
  source: { type: String, enum: ['local', 'dsi'], required: true },
  purchaseId: { type: String, required: true },
  purchaseRef: { type: Schema.Types.ObjectId, ref: 'Purchase' },
  number: { type: Number, required: true },
  date: { type: Date, required: true },
  supplier: { type: String, required: true },
  supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier' },
  purchaseDocument: { type: String, required: true },
  purchaseNumber: { type: String, default: '' },
  amount: { type: Number, required: true, min: 0 },
  dsiMovementId: Number,
  dsiNumber: String,
  dsiCancelled: Boolean,
  dsiAllocationCount: Number,
}, { versionKey: false });

paymentOrderSchema.index({ businessId: 1, source: 1, purchaseId: 1 });

export const PaymentOrder = model('PaymentOrder', paymentOrderSchema);
export type StoredPaymentOrder = InferSchemaType<typeof paymentOrderSchema>;
