import { Schema, model, Document, Types } from 'mongoose';

export interface ISequenceCounter extends Document {
  businessId: Types.ObjectId;
  key: string;
  value: number;
  createdAt: Date;
  updatedAt: Date;
}

const sequenceCounterSchema = new Schema<ISequenceCounter>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    key: { type: String, required: true, trim: true },
    value: { type: Number, required: true, min: 0, default: 0 },
  },
  {
    timestamps: true,
  },
);

sequenceCounterSchema.index({ businessId: 1, key: 1 }, { unique: true });

export const SequenceCounter = model<ISequenceCounter>('SequenceCounter', sequenceCounterSchema);
