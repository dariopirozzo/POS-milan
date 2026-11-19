import { Schema, model, Document, Types } from 'mongoose';

export interface ICustomer extends Document {
  businessId: Types.ObjectId;
  name: string;
  email?: string;
  phone?: string;
  documentType?: number;
  documentNumber?: string;
  conditionIvaReceptorId?: number;
  address?: string;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const customerSchema = new Schema<ICustomer>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, trim: true, lowercase: true },
    phone: { type: String, trim: true },
    documentType: { type: Number, min: 1 },
    documentNumber: { type: String, trim: true },
    conditionIvaReceptorId: { type: Number, min: 1, default: 5 },
    address: { type: String, trim: true },
    notes: { type: String, trim: true },
  },
  {
    timestamps: true,
  }
);

customerSchema.index({ businessId: 1, name: 1 });
customerSchema.index({ businessId: 1, documentType: 1, documentNumber: 1 });

export const Customer = model<ICustomer>('Customer', customerSchema);
