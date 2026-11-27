import { Document, Schema, Types, model } from 'mongoose';

export type DraftBaseline = 'undecided' | 'keep' | 'empty';

export interface IPurchaseOrderDraft extends Document {
  businessId: Types.ObjectId;
  fileName: string;
  originalFile: Buffer;
  fileSize: number;
  fileHash: string;
  templateId: string;
  templateVersion: number;
  list: { label?: string; validity?: string };
  /** What to do with the quantities that came inside the supplier file. */
  baseline: DraftBaseline;
  preloadedCount: number;
  orderedLines: number;
  /** Final quantity per row id. 0 means the employee removed the product. */
  quantities: Map<string, number>;
  headerValues: Map<string, string>;
  createdAt: Date;
  updatedAt: Date;
}

const draftSchema = new Schema<IPurchaseOrderDraft>({
  businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
  fileName: { type: String, required: true, trim: true },
  originalFile: { type: Buffer, required: true, select: false },
  fileSize: { type: Number, required: true },
  fileHash: { type: String, required: true },
  templateId: { type: String, required: true },
  templateVersion: { type: Number, required: true },
  list: { label: String, validity: String },
  baseline: { type: String, enum: ['undecided', 'keep', 'empty'], default: 'undecided' },
  preloadedCount: { type: Number, default: 0 },
  orderedLines: { type: Number, default: 0 },
  quantities: { type: Map, of: Number, default: {} },
  headerValues: { type: Map, of: String, default: {} },
}, { timestamps: true });

draftSchema.index({ businessId: 1, updatedAt: -1 });

// Drafts are supplier worksheets, not purchases: they never touch stock, costs or the purchases collection.
export const PurchaseOrderDraft = model<IPurchaseOrderDraft>('PurchaseOrderDraft', draftSchema);
