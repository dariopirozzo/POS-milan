import { Schema, model, Document, Types } from 'mongoose';
import { SINGLE_PAYMENT_METHODS, type PaymentTotals } from '../utils/sales';

export type CashRegisterStatus = 'open' | 'closed';
export type CashRegisterCloseTrigger = 'manual' | 'scheduled';

export interface ICashRegisterSession extends Document {
  businessId: Types.ObjectId;
  source?: 'milan' | 'dsi';
  dsiId?: number;
  operatorName?: string;
  legacyDsi?: Record<string, unknown>;
  openedByUserId?: Types.ObjectId;
  closedByUserId?: Types.ObjectId;
  closeTrigger?: CashRegisterCloseTrigger;
  status: CashRegisterStatus;
  openingCash: number;
  expectedCash: number;
  actualCash?: number;
  difference?: number;
  salesCount: number;
  salesTotal: number;
  paymentTotals: PaymentTotals;
  supplierPaymentTotals: PaymentTotals;
  supplierPayments: Array<{
    id: string;
    supplierName: string;
    amount: number;
    paymentMethod: (typeof SINGLE_PAYMENT_METHODS)[number];
    note?: string;
    createdAt: Date;
    createdByUserId: Types.ObjectId;
  }>;
  openedAt: Date;
  closedAt?: Date;
  closureTicketPayload?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const paymentTotalsSchema = new Schema<PaymentTotals>(
  {
    cash: { type: Number, required: true, min: 0, default: 0 },
    transfer: { type: Number, required: true, min: 0, default: 0 },
    credit_card: { type: Number, required: true, min: 0, default: 0 },
    debit_card: { type: Number, required: true, min: 0, default: 0 },
  },
  { _id: false }
);

const supplierPaymentSchema = new Schema(
  {
    id: { type: String, required: true },
    supplierName: { type: String, required: true, trim: true },
    amount: { type: Number, required: true, min: 0 },
    paymentMethod: { type: String, enum: [...SINGLE_PAYMENT_METHODS], required: true },
    note: { type: String, trim: true },
    createdAt: { type: Date, required: true, default: Date.now },
    createdByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { _id: false }
);

const cashRegisterSessionSchema = new Schema<ICashRegisterSession>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    source: { type: String, enum: ['milan', 'dsi'], default: 'milan', index: true },
    dsiId: { type: Number, index: true },
    operatorName: { type: String, trim: true },
    legacyDsi: { type: Schema.Types.Mixed },
    openedByUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    closedByUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    closeTrigger: { type: String, enum: ['manual', 'scheduled'], default: 'manual' },
    status: { type: String, enum: ['open', 'closed'], required: true, default: 'open' },
    openingCash: { type: Number, required: true, min: 0, default: 0 },
    expectedCash: { type: Number, required: true, min: 0, default: 0 },
    actualCash: { type: Number, min: 0 },
    difference: { type: Number },
    salesCount: { type: Number, required: true, min: 0, default: 0 },
    salesTotal: { type: Number, required: true, min: 0, default: 0 },
    paymentTotals: { type: paymentTotalsSchema, required: true, default: () => ({}) },
    supplierPaymentTotals: { type: paymentTotalsSchema, required: true, default: () => ({}) },
    supplierPayments: { type: [supplierPaymentSchema], required: true, default: () => [] },
    openedAt: { type: Date, required: true, default: Date.now },
    closedAt: { type: Date },
    closureTicketPayload: { type: Schema.Types.Mixed },
  },
  {
    timestamps: true,
  }
);

cashRegisterSessionSchema.index(
  { businessId: 1, status: 1 },
  { unique: true, partialFilterExpression: { status: 'open' } }
);
cashRegisterSessionSchema.index({ businessId: 1, openedAt: -1 });
cashRegisterSessionSchema.index({ businessId: 1, closedAt: -1 });

export const CashRegisterSession = model<ICashRegisterSession>(
  'CashRegisterSession',
  cashRegisterSessionSchema
);
