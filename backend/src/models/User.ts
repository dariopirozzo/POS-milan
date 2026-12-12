import { Schema, model, Document, Types } from 'mongoose';

export type IUserRole = 'admin' | 'employee';

export interface IUser extends Document {
  name: string;
  email?: string;
  username?: string;
  password: string;
  disabled: boolean;
  accessVersion: number;
  businessId: Types.ObjectId;
  role: IUserRole;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: function (this: IUser) { return !this.username; }, lowercase: true, trim: true },
    username: { type: String, required: function (this: IUser) { return !this.email; }, lowercase: true, trim: true, match: /^[a-z0-9._-]+$/ },
    disabled: { type: Boolean, default: false },
    accessVersion: { type: Number, default: 0 },
    password: { type: String, required: true },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    role: { type: String, enum: ['admin', 'employee'], required: true, default: 'admin' },
  },
  {
    timestamps: true,
  }
);

userSchema.index({ email: 1 }, { name: 'email_unique_sparse', unique: true, sparse: true });
userSchema.index({ username: 1 }, { unique: true, sparse: true });

export const User = model<IUser>('User', userSchema);
