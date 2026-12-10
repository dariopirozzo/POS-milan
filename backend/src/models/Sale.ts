import { Schema, model, Document, Types } from 'mongoose';
import {
  BILLING_STATUSES,
  INVOICE_TYPES,
  PAYMENT_METHODS,
  SALE_STATUSES,
  SINGLE_PAYMENT_METHODS,
  type BillingStatus,
  type FiscalInvoice,
  type InvoiceType,
  type PaymentAllocation,
  type PaymentMethod,
  type SaleStatus,
  type SinglePaymentMethod,
  TICKET_STATUSES,
  type TicketStatus,
} from '../utils/sales';

interface ISalePaymentAllocation extends PaymentAllocation {}

export interface ISaleCustomerSnapshot {
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  documentType?: number | null;
  documentNumber?: string | null;
  conditionIvaReceptorId?: number | null;
  address?: string | null;
}

export interface ISale extends Document {
  businessId: Types.ObjectId;
  source?: 'milan' | 'dsi';
  createdByUserId?: Types.ObjectId;
  customerId?: Types.ObjectId;
  customerSnapshot?: ISaleCustomerSnapshot | null;
  salesOrigin?: 'pos' | 'customers';
  salesPointCode?: string;
  status: SaleStatus;
  ticketNumber?: number;
  subtotal: number;
  discountPercentage: number;
  discountAmount: number;
  total: number;
  invoiceType: InvoiceType;
  paymentMethod: PaymentMethod;
  paymentBreakdown: ISalePaymentAllocation[];
  receiptAllocations?: Array<{ referenceId: Types.ObjectId; kind: 'receipt' | 'credit'; amount: number }>;
  initialPayment?: number;
  accountReceipts?: Array<{
    reference: string;
    method: SinglePaymentMethod;
    amount: number;
    sessionId: Types.ObjectId;
    userId: Types.ObjectId;
    createdAt: Date;
  }>;
  clientReference?: string;
  cashRegisterSessionId?: Types.ObjectId;
  billingStatus: BillingStatus;
  fiscalEmissionStartedAt?: Date;
  billingError?: string;
  fiscalInvoice?: FiscalInvoice | null;
  ticketStatus: TicketStatus;
  ticketPayload?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const salePaymentAllocationSchema = new Schema<ISalePaymentAllocation>(
  {
    method: {
      type: String,
      enum: [...SINGLE_PAYMENT_METHODS],
      required: true,
    },
    amount: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const saleCustomerSnapshotSchema = new Schema<ISaleCustomerSnapshot>(
  {
    id: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, trim: true },
    phone: { type: String, trim: true },
    documentType: { type: Number },
    documentNumber: { type: String, trim: true },
    conditionIvaReceptorId: { type: Number },
    address: { type: String, trim: true },
  },
  { _id: false }
);

const saleSchema = new Schema<ISale>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    source: { type: String, enum: ['milan', 'dsi'], default: 'milan', index: true },
    createdByUserId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', index: true },
    customerSnapshot: { type: saleCustomerSnapshotSchema },
    salesOrigin: { type: String, enum: ['pos', 'customers'], index: true },
    salesPointCode: { type: String, trim: true, index: true },
    status: {
      type: String,
      enum: [...SALE_STATUSES],
      required: true,
      default: 'completed',
      index: true,
    },
    ticketNumber: { type: Number, min: 1 },
    subtotal: { type: Number, required: true, min: 0, default: 0 },
    discountPercentage: { type: Number, required: true, min: 0, max: 100, default: 0 },
    discountAmount: { type: Number, required: true, min: 0, default: 0 },
    total: { type: Number, required: true, min: 0 },
    invoiceType: {
      type: String,
      enum: [...INVOICE_TYPES],
      required: true,
      default: 'consumer_final',
    },
    paymentMethod: {
      type: String,
      enum: [...PAYMENT_METHODS],
      required(this: ISale): boolean { return this.source !== 'dsi'; },
    },
    paymentBreakdown: {
      type: [salePaymentAllocationSchema],
      required: true,
      default: [],
    },
    receiptAllocations: {
      type: [new Schema({
        referenceId: { type: Schema.Types.ObjectId, required: true },
        kind: { type: String, enum: ['receipt', 'credit'], required: true },
        amount: { type: Number, required: true },
      }, { _id: false })],
      default: undefined,
    },
    initialPayment: { type: Number, min: 0 },
    accountReceipts: {
      type: [new Schema({
        reference: { type: String, required: true },
        method: { type: String, enum: [...SINGLE_PAYMENT_METHODS], required: true },
        amount: { type: Number, required: true, min: 0.01 },
        sessionId: { type: Schema.Types.ObjectId, required: true },
        userId: { type: Schema.Types.ObjectId, required: true },
        createdAt: { type: Date, required: true },
      }, { _id: false })],
      default: undefined,
    },
    clientReference: { type: String, trim: true },
    cashRegisterSessionId: { type: Schema.Types.ObjectId, ref: 'CashRegisterSession', index: true },
    billingStatus: {
      type: String,
      enum: [...BILLING_STATUSES],
      required: true,
      default: 'not_applicable',
    },
    billingError: { type: String },
    fiscalEmissionStartedAt: Date,
    fiscalInvoice: { type: Schema.Types.Mixed },
    ticketStatus: {
      type: String,
      enum: [...TICKET_STATUSES],
      required: true,
      default: 'not_requested',
    },
    ticketPayload: { type: Schema.Types.Mixed },
  },
  {
    timestamps: true,
  }
);

saleSchema.index({ businessId: 1, createdAt: -1 });
saleSchema.index({ businessId: 1, createdByUserId: 1, createdAt: -1 });
saleSchema.index({ businessId: 1, customerId: 1, createdAt: -1 });
saleSchema.index({ businessId: 1, salesPointCode: 1, createdAt: -1 });
saleSchema.index({ businessId: 1, cashRegisterSessionId: 1, createdAt: -1 });
saleSchema.index({ businessId: 1, 'accountReceipts.sessionId': 1 });
saleSchema.index(
  { businessId: 1, clientReference: 1 },
  { unique: true, partialFilterExpression: { clientReference: { $exists: true, $type: 'string' } } }
);
saleSchema.index(
  { businessId: 1, ticketNumber: 1 },
  { unique: true, partialFilterExpression: { ticketNumber: { $exists: true } } }
);

export const Sale = model<ISale>('Sale', saleSchema);
