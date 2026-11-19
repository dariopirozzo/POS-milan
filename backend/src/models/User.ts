import { Schema, model, Document, Types } from 'mongoose';

export type IUserRole = 'admin' | 'employee';

export interface IUser extends Document {
  name: string;
  email: string;
  password: string;
  businessId: Types.ObjectId;
  role: IUserRole;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    role: { type: String, enum: ['admin', 'employee'], required: true, default: 'admin' },
  },
  {
    timestamps: true,
  }
);

export const User = model<IUser>('User', userSchema);
