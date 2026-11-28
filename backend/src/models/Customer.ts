import { Schema, model, Document, Types } from 'mongoose';
import { profileTextFields, profileNumberFields, type CustomerProfile } from '../utils/customer-profile';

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
  profile?: CustomerProfile;
  createdByName?: string;
  inactive?: boolean;
  deletedAt?: Date;
  salesRevision?: number;
  dsiId?: number;
  dsiArchivedAt?: Date;
  legacyDsi?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const profileSchema = new Schema<CustomerProfile>({
  ...Object.fromEntries(profileTextFields.map(key => [key, { type: String, trim: true }])),
  ...Object.fromEntries(profileNumberFields.map(key => [key, { type: Number, min: 0 }])),
}, { _id: false });

export const activeCustomerFilter = {
  $nor: [
    { inactive: true },
    { inactive: { $exists: false }, $or: [
      { dsiArchivedAt: { $type: 'date' } },
      { deletedAt: { $type: 'date' } },
    ] },
  ],
};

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
    profile: profileSchema,
    createdByName: String,
    inactive: Boolean,
    deletedAt: Date,
    salesRevision: Number,
    dsiId: Number,
    dsiArchivedAt: Date,
    legacyDsi: Schema.Types.Mixed,
  },
  {
    timestamps: true,
  }
);

customerSchema.index({ businessId: 1, name: 1 });
customerSchema.index({ businessId: 1, documentType: 1, documentNumber: 1 });

export const Customer = model<ICustomer>('Customer', customerSchema);
