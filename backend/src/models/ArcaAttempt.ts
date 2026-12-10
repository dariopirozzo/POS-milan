import { model, Schema } from 'mongoose';
import type { Arca } from '@arcasdk/core';
import type { FiscalInvoice } from '../utils/sales';

export type ArcaVoucher = Parameters<Arca['electronicBillingService']['createVoucher']>[0];

interface ArcaAttemptRecord {
  operationKey: string;
  series: string;
  current: boolean;
  state: 'pending' | 'approved' | 'rejected';
  request?: ArcaVoucher;
  sentAt?: Date;
  invoice?: FiscalInvoice;
  creditNoteReason?: string;
  rejection?: string;
  createdAt: Date;
}

const arcaAttemptSchema = new Schema<ArcaAttemptRecord>({
  operationKey: { type: String, required: true },
  series: { type: String, required: true },
  current: { type: Boolean, required: true },
  state: { type: String, required: true, enum: ['pending', 'approved', 'rejected'] },
  request: Schema.Types.Mixed,
  sentAt: Date,
  invoice: Schema.Types.Mixed,
  creditNoteReason: String,
  rejection: String,
}, { timestamps: true });

arcaAttemptSchema.index({ operationKey: 1 }, {
  unique: true, partialFilterExpression: { current: true },
});
arcaAttemptSchema.index({ series: 1 }, {
  unique: true, partialFilterExpression: { state: 'pending' },
});

export const ArcaAttempt = model('ArcaAttempt', arcaAttemptSchema);
