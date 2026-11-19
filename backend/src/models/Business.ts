import { Schema, model, Document } from 'mongoose';

export interface IBusiness extends Document {
  name: string;
  address: string;
  taxRate: number;
  arcaCuil?: string;
  arcaTokenEncrypted?: string;
  arcaTokenUpdatedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const businessSchema = new Schema<IBusiness>(
  {
    name: { type: String, required: true, trim: true },
    address: { type: String, required: true, trim: true },
    taxRate: { type: Number, required: true, min: 0, default: 21 },
    arcaCuil: { type: String, trim: true },
    arcaTokenEncrypted: { type: String },
    arcaTokenUpdatedAt: { type: Date },
  },
  {
    timestamps: true,
  }
);

export const Business = model<IBusiness>('Business', businessSchema);
