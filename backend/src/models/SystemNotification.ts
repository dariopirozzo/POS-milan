import { Document, Schema, Types, model } from 'mongoose';

export const SYSTEM_NOTIFICATION_SEVERITIES = ['info', 'warning', 'critical', 'success'] as const;
export type SystemNotificationSeverity = (typeof SYSTEM_NOTIFICATION_SEVERITIES)[number];

export interface ISystemNotification extends Document {
  businessId: Types.ObjectId;
  title: string;
  body: string;
  severity: SystemNotificationSeverity;
  category: 'cash_register';
  actionLabel?: string | null;
  actionPath?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const systemNotificationSchema = new Schema<ISystemNotification>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    title: { type: String, required: true, trim: true },
    body: { type: String, required: true, trim: true },
    severity: {
      type: String,
      enum: [...SYSTEM_NOTIFICATION_SEVERITIES],
      required: true,
      default: 'info',
    },
    category: {
      type: String,
      enum: ['cash_register'],
      required: true,
      default: 'cash_register',
    },
    actionLabel: { type: String, trim: true, default: null },
    actionPath: { type: String, trim: true, default: null },
  },
  {
    timestamps: true,
  },
);

systemNotificationSchema.index({ businessId: 1, createdAt: -1 });

export const SystemNotification = model<ISystemNotification>('SystemNotification', systemNotificationSchema);
