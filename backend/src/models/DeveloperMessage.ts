import { Document, Schema, Types, model } from 'mongoose';

export const DEVELOPER_MESSAGE_SEVERITIES = ['info', 'warning', 'critical', 'success'] as const;
export type DeveloperMessageSeverity = (typeof DEVELOPER_MESSAGE_SEVERITIES)[number];

export interface IDeveloperMessage extends Document {
  businessId?: Types.ObjectId | null;
  title: string;
  body: string;
  severity: DeveloperMessageSeverity;
  actionLabel?: string;
  actionPath?: string;
  sentBy?: string;
  startsAt: Date;
  expiresAt?: Date | null;
  archivedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const developerMessageSchema = new Schema<IDeveloperMessage>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', index: true, default: null },
    title: { type: String, required: true, trim: true },
    body: { type: String, required: true, trim: true },
    severity: {
      type: String,
      enum: [...DEVELOPER_MESSAGE_SEVERITIES],
      required: true,
      default: 'info',
    },
    actionLabel: { type: String, trim: true },
    actionPath: { type: String, trim: true },
    sentBy: { type: String, trim: true },
    startsAt: { type: Date, required: true, default: Date.now },
    expiresAt: { type: Date, default: null },
    archivedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
  }
);

developerMessageSchema.index({ businessId: 1, startsAt: -1, createdAt: -1 });
developerMessageSchema.index({ archivedAt: 1, expiresAt: 1 });

export const DeveloperMessage = model<IDeveloperMessage>('DeveloperMessage', developerMessageSchema);
