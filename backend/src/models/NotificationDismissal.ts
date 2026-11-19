import { Schema, model, Document, Types } from 'mongoose';

export interface INotificationDismissal extends Document {
  userId: Types.ObjectId;
  businessId: Types.ObjectId;
  notificationId: string;
  sourceUpdatedAt: Date;
  dismissedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const notificationDismissalSchema = new Schema<INotificationDismissal>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    notificationId: { type: String, required: true, trim: true },
    sourceUpdatedAt: { type: Date, required: true },
    dismissedAt: { type: Date, required: true, default: Date.now },
  },
  {
    timestamps: true,
  }
);

notificationDismissalSchema.index({ userId: 1, notificationId: 1 }, { unique: true });
notificationDismissalSchema.index({ businessId: 1, notificationId: 1 });

export const NotificationDismissal = model<INotificationDismissal>(
  'NotificationDismissal',
  notificationDismissalSchema
);
