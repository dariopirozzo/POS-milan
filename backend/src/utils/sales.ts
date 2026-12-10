import { AppError } from './appError';

export const SINGLE_PAYMENT_METHODS = ['cash', 'transfer', 'credit_card', 'debit_card'] as const;
export const PAYMENT_METHODS = [...SINGLE_PAYMENT_METHODS, 'mixed'] as const;
export const INVOICE_TYPES = ['consumer_final', 'fiscal_ticket'] as const;
export const TICKET_STATUSES = ['not_requested', 'ready', 'printed'] as const;
export const BILLING_STATUSES = ['not_applicable', 'pending', 'billed'] as const;
export const SALE_STATUSES = ['completed', 'pending_billing', 'cancelled'] as const;

export type SinglePaymentMethod = (typeof SINGLE_PAYMENT_METHODS)[number];
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export type InvoiceType = (typeof INVOICE_TYPES)[number];
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export type BillingStatus = (typeof BILLING_STATUSES)[number];
export type SaleStatus = (typeof SALE_STATUSES)[number];

export type PaymentAllocation = {
  method: SinglePaymentMethod;
  amount: number;
};

export type FiscalInvoice = {
  provider: 'arca';
  issuerCuit?: number;
  issuerName?: string;
  issuerGrossIncomeRegistration?: string;
  issuerActivityStartDate?: string;
  issuerVatLabel?: string;
  netAmount?: number;
  vatAmount?: number;
  vatBreakdown?: Array<{ rate: number; netAmount: number; vatAmount: number }>;
  fiscalDate?: string;
  legend?: string;
  observations?: Array<{ code?: number; message?: string }>;
  pointOfSale: number;
  voucherType: number;
  voucherNumber: number;
  cae: string;
  caeDueDate: string;
  documentType: number;
  documentNumber: number;
  total: number;
  currency: string;
  pdfUrl?: string | null;
};

export type PaymentTotals = Record<SinglePaymentMethod, number>;

export function roundAmount(value: number, decimals = 2) {
  return Number(value.toFixed(decimals));
}

export function emptyPaymentTotals(): PaymentTotals {
  return {
    cash: 0,
    transfer: 0,
    credit_card: 0,
    debit_card: 0,
  };
}

export function normalizeLegacyPaymentMethod(method?: string | null): PaymentMethod {
  switch (method) {
    case 'cash':
    case 'transfer':
    case 'credit_card':
    case 'debit_card':
    case 'mixed':
      return method;
    case 'card':
      return 'credit_card';
    case 'mercadopago':
      return 'transfer';
    default:
      return 'cash';
  }
}

export function normalizeInvoiceType(invoiceType?: string | null): InvoiceType {
  return invoiceType === 'fiscal_ticket' ? 'fiscal_ticket' : 'consumer_final';
}

export function normalizeTicketStatus(ticketStatus?: string | null): TicketStatus {
  return ticketStatus === 'printed' || ticketStatus === 'ready' ? ticketStatus : 'not_requested';
}

export function normalizeBillingStatus(
  billingStatus?: string | null,
  invoiceType?: string | null,
  hasFiscalInvoice = false
): BillingStatus {
  if (billingStatus === 'billed' || billingStatus === 'pending') {
    return billingStatus;
  }

  if (hasFiscalInvoice) {
    return 'billed';
  }

  return normalizeInvoiceType(invoiceType) === 'fiscal_ticket' ? 'pending' : 'not_applicable';
}

export function normalizeSaleStatus(status?: string | null): SaleStatus {
  if (status === 'pending_billing' || status === 'cancelled') {
    return status;
  }

  return 'completed';
}

export function getInitialBreakdown(sale: {
  paymentMethod?: string | null;
  paymentBreakdown?: PaymentAllocation[];
  total: number;
  initialPayment?: number;
}) {
  if (sale.initialPayment === 0) return [];
  return normalizePaymentBreakdown({
    paymentMethod: sale.paymentMethod,
    paymentBreakdown: sale.paymentBreakdown,
    total: sale.initialPayment ?? sale.total,
  }).paymentBreakdown;
}

function normalizeSingleMethod(method?: string | null): SinglePaymentMethod {
  const normalized = normalizeLegacyPaymentMethod(method);

  if (normalized === 'mixed') {
    throw new AppError('Mixed payment is only allowed as aggregate payment method', 400);
  }

  return normalized;
}

export function normalizePaymentBreakdown(input: {
  paymentMethod?: string | null;
  paymentBreakdown?: Array<{ method?: string | null; amount?: number | null }>;
  total: number;
}) {
  const paymentMethod = normalizeLegacyPaymentMethod(input.paymentMethod);
  const total = roundAmount(input.total);

  if (paymentMethod === 'mixed') {
    const breakdown = (input.paymentBreakdown ?? [])
      .map((entry) => ({
        method: normalizeSingleMethod(entry.method),
        amount: roundAmount(Number(entry.amount ?? 0)),
      }))
      .filter((entry) => entry.amount > 0);

    if (breakdown.length < 2) {
      throw new AppError('Mixed payment requires at least two payment allocations', 400);
    }

    const totalBreakdown = roundAmount(
      breakdown.reduce((sum, entry) => sum + entry.amount, 0)
    );

    if (Math.abs(totalBreakdown - total) > 0.01) {
      throw new AppError('Mixed payment allocation must match sale total', 400);
    }

    return {
      paymentMethod,
      paymentBreakdown: breakdown,
    };
  }

  return {
    paymentMethod,
    paymentBreakdown: [{ method: normalizeSingleMethod(paymentMethod), amount: total }],
  };
}

export function paymentTotalsFromBreakdown(paymentBreakdown: PaymentAllocation[]) {
  return paymentBreakdown.reduce<PaymentTotals>((totals, entry) => {
    totals[entry.method] = roundAmount(totals[entry.method] + entry.amount);
    return totals;
  }, emptyPaymentTotals());
}

export function mergePaymentTotals(base: PaymentTotals, next: Partial<PaymentTotals>) {
  return {
    cash: roundAmount(base.cash + (next.cash ?? 0)),
    transfer: roundAmount(base.transfer + (next.transfer ?? 0)),
    credit_card: roundAmount(base.credit_card + (next.credit_card ?? 0)),
    debit_card: roundAmount(base.debit_card + (next.debit_card ?? 0)),
  } satisfies PaymentTotals;
}
