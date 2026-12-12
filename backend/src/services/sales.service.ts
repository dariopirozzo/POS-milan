import { ArcaAttempt } from '../models/ArcaAttempt';
import mongoose from 'mongoose';
import { afipBillingService, canCreditInvoice, creditNoteOperationKey } from './afip-billing.service';
import type { ArcaSalesOrigin } from './arca-client';
import { Business, type IBusiness } from '../models/Business';
import { CashRegisterSession, type ICashRegisterSession } from '../models/CashRegisterSession';
import { Customer, activeCustomerFilter, type ICustomer } from '../models/Customer';
import { Product, type VatTreatment } from '../models/Product';
import { Sale, type ISaleCustomerSnapshot, type ISale } from '../models/Sale';
import { SequenceCounter } from '../models/SequenceCounter';
import { StockMovement } from '../models/StockMovement';
import { User } from '../models/User';
import { salesRepository } from '../repositories/sales.repository';
import { type SaleTicketCustomer, type SaleTicketPayload } from '../utils/receipt';
import { AppError } from '../utils/appError';
import {
  CONSUMER_IDENTIFICATION_MINIMUM,
  INVOICE_A_CONDITIONS,
  normalizeFiscalRecipient,
  storedInvoiceLetter,
  type FiscalRecipientInput,
  type InvoiceLetter,
  type SaleInvoiceSelection,
} from '../utils/fiscal-recipient';
import {
  getInitialBreakdown,
  mergePaymentTotals,
  normalizeBillingStatus,
  normalizeInvoiceType,
  normalizeLegacyPaymentMethod,
  normalizePaymentBreakdown,
  normalizeSaleStatus,
  normalizeTicketStatus,
  paymentTotalsFromBreakdown,
  roundAmount,
  type BillingStatus,
  type FiscalInvoice,
  type InvoiceType,
  type PaymentAllocation,
  type PaymentMethod,
  type SaleStatus,
  type SinglePaymentMethod,
} from '../utils/sales';

interface CreateSaleInput {
  clientReference?: string;
  invoiceType?: string;
  invoiceLetter?: InvoiceLetter;
  fiscalRecipient?: FiscalRecipientInput | null;
  paymentMethod?: string;
  paymentBreakdown?: Array<{
    method?: string;
    amount?: number;
  }>;
  discountPercentage?: number;
  printRequested?: boolean;
  customerId?: string;
  initialPayment?: number;
  items: Array<{
    productId: string;
    quantity: number;
    price?: number;
  }>;
}

import { MAX_SALE_UNITS } from '../utils/sale-limits';
const TRANSACTION_RETRY_LIMIT = 3;

type SaleItemPayload = {
  productId: string;
  productName: string;
  quantity: number;
  stockDeducted?: number;
  stockAfterSale?: number;
  price: number;
  barcode?: string | null;
  vatTreatment?: VatTreatment | null;
};

type BillingAttemptInput = {
  businessId: string;
  business: IBusiness;
  saleId: string;
  salesOrigin: ArcaSalesOrigin;
  createdAt: Date;
  total: number;
  baseTicketPayload: SaleTicketPayload;
  replaceRecipient?: boolean;
};

type CreatedSaleRecord = {
  saleId: string;
  billingAttempt: BillingAttemptInput | null;
  requiresOperationalConfirmation: boolean;
};

function mapUserSummary(user?: { _id: unknown; name: string; email?: string } | null) {
  if (!user) {
    return null;
  }

  return {
    id: String(user._id),
    name: user.name,
    email: user.email ?? "",
  };
}

function mapSessionSummary(session: {
  _id: unknown;
  status: string;
  openedAt: Date;
  closedAt?: Date | null;
}) {
  return {
    id: String(session._id),
    status: session.status,
    openedAt: session.openedAt,
    closedAt: session.closedAt ?? null,
  };
}

function mapCustomerSnapshot(customer?: ICustomer | ISaleCustomerSnapshot | null): ISaleCustomerSnapshot | null {
  if (!customer) {
    return null;
  }

  const id = 'id' in customer ? customer.id : String(customer._id);

  return {
    id,
    name: customer.name,
    email: customer.email ?? null,
    phone: customer.phone ?? null,
    documentType: customer.documentType ?? null,
    documentNumber: customer.documentNumber ?? null,
    conditionIvaReceptorId: customer.conditionIvaReceptorId ?? 5,
    address: customer.address ?? null,
  };
}

function buildSaleTicketPayload(input: {
  saleId: string;
  businessId: string;
  businessName: string;
  businessAddress: string;
  businessCuil?: string;
  taxRate: number;
  ticketNumber: number;
  createdAt: Date;
  invoiceType: InvoiceType;
  invoiceLetter?: InvoiceLetter;
  paymentMethod: PaymentMethod;
  paymentBreakdown: PaymentAllocation[];
  initialPayment?: number;
  subtotal: number;
  discountPercentage: number;
  discountAmount: number;
  total: number;
  items: SaleItemPayload[];
  customer?: SaleTicketCustomer | null;
  cashRegisterSessionId?: string;
  billingStatus: BillingStatus;
  billingError?: string | null;
  fiscalInvoice?: FiscalInvoice | null;
}): SaleTicketPayload {
  return {
    type: 'sale_ticket',
    saleId: input.saleId,
    businessId: input.businessId,
    businessName: input.businessName,
    businessAddress: input.businessAddress,
    businessCuil: input.businessCuil?.trim() || null,
    taxRate: roundAmount(input.taxRate, 2),
    ticketNumber: input.ticketNumber,
    createdAt: input.createdAt.toISOString(),
    invoiceType: input.invoiceType,
    invoiceLetter: input.invoiceLetter,
    paymentMethod: input.paymentMethod,
    paymentBreakdown: input.paymentBreakdown,
    initialPayment: input.initialPayment,
    subtotal: input.subtotal,
    discountPercentage: input.discountPercentage,
    discountAmount: input.discountAmount,
    cashRegisterSessionId: input.cashRegisterSessionId ?? null,
    customer: input.customer ?? null,
    items: input.items.map((item) => ({
      productId: item.productId,
      description: item.productName,
      quantity: item.quantity,
      unitPrice: item.price,
      lineTotal: roundAmount(item.quantity * item.price),
      barcode: item.barcode ?? null,
      vatTreatment: item.vatTreatment,
    })),
    total: input.total,
    billingStatus: input.billingStatus,
    billingError: input.billingError ?? null,
    fiscalInvoice: input.fiscalInvoice ?? null,
  };
}

function shouldRetryWithoutTransaction(error: unknown) {
  if (!(error instanceof Error)) {
    return false;
  }

  return (
    /Transaction numbers are only allowed on a replica set member or mongos/i.test(error.message) ||
    /ClientSession must be from the same MongoClient/i.test(error.message)
  );
}

function isTransientTransactionError(error: unknown) {
  if (!(error instanceof Error)) {
    return false;
  }

  const labels = (error as Error & { errorLabelSet?: Set<string> }).errorLabelSet;
  const hasTransientLabel = labels instanceof Set && labels.has('TransientTransactionError');

  return (
    hasTransientLabel ||
    error.name === 'MongoServerError' && (error as { code?: number; codeName?: string }).code === 112 ||
    /Write conflict during plan execution/i.test(error.message) ||
    /TransientTransactionError/i.test(error.message)
  );
}

async function getNextSaleTicketNumber(
  businessId: string,
  session?: mongoose.ClientSession | null,
) {
  const counter = await SequenceCounter.findOneAndUpdate(
    { businessId, key: 'sale_ticket' },
    {
      $inc: { value: 1 },
      $setOnInsert: {
        businessId,
        key: 'sale_ticket',
      },
    },
    {
      new: true,
      upsert: true,
      ...(session ? { session } : {}),
    },
  );

  return Number(counter?.value ?? 1);
}

function createPendingTicketPayload(input: {
  ticketPayload: SaleTicketPayload;
  billingError: string;
}) {
  return {
    ...input.ticketPayload,
    billingStatus: 'pending' as const,
    billingError: input.billingError,
    fiscalInvoice: null,
  };
}

function normalizeDiscountPercentage(value: number | undefined) {
  const parsed = Number(value ?? 0);

  if (!Number.isFinite(parsed)) {
    return 0;
  }

  return roundAmount(Math.min(100, Math.max(0, parsed)), 2);
}

function getSaleFinancials(input: {
  subtotal: number;
  paymentMethod: PaymentMethod;
  discountPercentage?: number;
}) {
  const subtotal = roundAmount(input.subtotal);
  const discountPercentage = normalizeDiscountPercentage(input.discountPercentage);
  const discountAmount = roundAmount(Math.min(subtotal, subtotal * (discountPercentage / 100)));
  const total = roundAmount(Math.max(subtotal - discountAmount, 0));

  return {
    subtotal,
    discountPercentage,
    discountAmount,
    total,
  };
}

function getSaleItemUnits(items: CreateSaleInput['items']) {
  return items.reduce((sum, item) => sum + Number(item.quantity ?? 0), 0);
}

function mapSaleSummaryRow(input: {
  row: {
    _id: unknown;
    status?: string;
    subtotal?: number;
    discountPercentage?: number;
    discountAmount?: number;
    total?: number;
    createdAt: Date;
    invoiceType?: string;
    paymentMethod?: string;
    paymentBreakdown?: Array<{ method?: string; amount?: number }>;
    initialPayment?: number;
    createdByUserId?: unknown;
    customerId?: unknown;
    customerSnapshot?: ISaleCustomerSnapshot | null;
    ticketNumber?: number | null;
    itemCount?: number;
    ticketStatus?: string;
    billingStatus?: string;
    billingError?: string | null;
    fiscalInvoice?: FiscalInvoice | null;
    cashRegisterSessionId?: unknown;
    ticketPayload?: Record<string, unknown> | null;
  };
  sessionMap: Map<string, { _id: unknown; status: string; openedAt: Date; closedAt?: Date | null }>;
  userMap: Map<string, { _id: unknown; name: string; email?: string }>;
}) {
  const paymentMethod = normalizeLegacyPaymentMethod(String(input.row.paymentMethod ?? 'cash'));
  const paymentBreakdown = input.row.initialPayment === 0 ? [] : normalizePaymentBreakdown({
    paymentMethod,
    paymentBreakdown: Array.isArray(input.row.paymentBreakdown) ? input.row.paymentBreakdown : [],
    total: Number(input.row.initialPayment ?? input.row.total ?? 0),
  }).paymentBreakdown;

  const session = input.row.cashRegisterSessionId
    ? input.sessionMap.get(String(input.row.cashRegisterSessionId))
    : null;
  const createdById = input.row.createdByUserId
    ? String(input.row.createdByUserId)
    : (session as { openedByUserId?: unknown } | null)?.openedByUserId
      ? String((session as { openedByUserId?: unknown }).openedByUserId)
      : null;
  const soldBy = createdById ? input.userMap.get(createdById) ?? null : null;

  return {
    id: String(input.row._id),
    status: normalizeSaleStatus(input.row.status ?? null),
    ticketNumber: input.row.ticketNumber == null ? null : Number(input.row.ticketNumber),
    subtotal: Number(input.row.subtotal ?? input.row.total ?? 0),
    discountPercentage: Number(input.row.discountPercentage ?? 0),
    discountAmount: Number(input.row.discountAmount ?? 0),
    total: Number(input.row.total ?? 0),
    createdAt: input.row.createdAt,
    invoiceType: normalizeInvoiceType(String(input.row.invoiceType ?? 'consumer_final')),
    paymentMethod,
    paymentBreakdown,
    itemCount: Number(input.row.itemCount ?? 0),
    ticketStatus: normalizeTicketStatus(String(input.row.ticketStatus ?? 'not_requested')),
    billingStatus: normalizeBillingStatus(
      input.row.billingStatus ?? null,
      input.row.invoiceType ?? null,
      Boolean(input.row.fiscalInvoice),
    ),
    billingError: input.row.billingError ?? null,
    fiscalInvoice: input.row.fiscalInvoice ?? null,
    soldBy: mapUserSummary(soldBy),
    customer: mapCustomerSnapshot(input.row.customerSnapshot ?? null),
    cashRegisterSession: session ? mapSessionSummary(session) : null,
    ticketPayload: input.row.ticketPayload ?? null,
  };
}

export class SalesService {
  private async createSaleRecord(
    businessId: string,
    userId: string,
    input: CreateSaleInput,
    session?: mongoose.ClientSession | null,
  ): Promise<CreatedSaleRecord> {
    const totalUnits = getSaleItemUnits(input.items);

    if (totalUnits > MAX_SALE_UNITS) {
      throw new AppError(`La venta no puede superar ${MAX_SALE_UNITS} unidades en total`, 400);
    }

    const business = await Business.findById(businessId);

    if (!business) {
      throw new AppError('Negocio no encontrado', 404);
    }

    const requestedPaymentMethod = normalizeLegacyPaymentMethod(input.paymentMethod);
    const initialPayment = input.initialPayment === undefined ? undefined : roundAmount(input.initialPayment);
    const requiresFiscalInvoice = requestedPaymentMethod !== 'cash' && initialPayment !== 0 &&
      !(requestedPaymentMethod === 'transfer' && !input.customerId && input.invoiceType === 'consumer_final');
    const invoiceType = requiresFiscalInvoice ? 'fiscal_ticket' : 'consumer_final';
    const enteredRecipient = requiresFiscalInvoice && input.invoiceLetter && input.fiscalRecipient
      ? normalizeFiscalRecipient(input.invoiceLetter, input.fiscalRecipient)
      : null;
    let customerSnapshot: ISaleCustomerSnapshot | null = null;

    if (input.customerId) {
      // Share a write with customer deactivation so a concurrent sale checks the same record.
      const customerQuery = Customer.findOneAndUpdate({
        _id: input.customerId,
        businessId,
        ...activeCustomerFilter,
      }, {
        $inc: { salesRevision: 1 },
        ...(enteredRecipient && {
          $set: {
            documentType: enteredRecipient.documentType,
            documentNumber: enteredRecipient.documentNumber,
            conditionIvaReceptorId: enteredRecipient.conditionIvaReceptorId,
            ...(enteredRecipient.name && { name: enteredRecipient.name }),
            ...(enteredRecipient.address && { address: enteredRecipient.address }),
          },
        }),
      }, { new: true, timestamps: Boolean(enteredRecipient) });

      if (session) {
        customerQuery.session(session);
      }

      const customer = await customerQuery;

      if (!customer) {
        throw new AppError('Cliente no encontrado', 404);
      }

      customerSnapshot = mapCustomerSnapshot(customer);
    }

    const savedLetter = storedInvoiceLetter(customerSnapshot);
    const savedCondition = customerSnapshot?.conditionIvaReceptorId ?? 5;
    const suggestedLetter = INVOICE_A_CONDITIONS.includes(savedCondition) ? 'A' : 'B';
    const invoiceLetter = requiresFiscalInvoice ? input.invoiceLetter ?? savedLetter ?? suggestedLetter : undefined;
    const useSavedRecipient = invoiceLetter === 'A' || savedCondition !== 5;
    if (requiresFiscalInvoice && input.fiscalRecipient === null && savedCondition !== 5) {
      throw new AppError('La condición frente al IVA de este cliente requiere identificarlo.', 400);
    }
    let fiscalRecipient = invoiceLetter
      ? enteredRecipient ?? normalizeFiscalRecipient(invoiceLetter, input.fiscalRecipient !== null && useSavedRecipient ? customerSnapshot : null)
      : null;
    const shouldDeferOperationalImpact = Boolean(customerSnapshot) && requiresFiscalInvoice;
    let subtotal = 0;
    const saleItemsPayload: SaleItemPayload[] = [];

    for (const item of input.items) {
      const productQuery = shouldDeferOperationalImpact
        ? Product.findOne({
            _id: item.productId,
            businessId,
          })
        : Product.findOneAndUpdate(
            {
              _id: item.productId,
              businessId,
            },
            [{ $set: { stock: { $subtract: [{ $ifNull: ['$stock', 0] }, item.quantity] } } }],
            {
              new: false,
            },
          );

      if (session) {
        productQuery.session(session);
      }

      const product = await productQuery;

      if (!product) {
        throw new AppError(`El producto ya no existe: ${item.productId}`, 404);
      }

      const resolvedPrice = item.price ?? product.price;
      subtotal += resolvedPrice * item.quantity;

      saleItemsPayload.push({
        productId: String(product._id),
        productName: product.name,
        quantity: item.quantity,
        stockDeducted: shouldDeferOperationalImpact ? 0 : item.quantity,
        stockAfterSale: shouldDeferOperationalImpact ? undefined : (product.stock ?? 0) - item.quantity,
        price: resolvedPrice,
        barcode: product.barcode ?? null,
        vatTreatment: product.vatTreatment ?? null,
      });
    }

    const financials = getSaleFinancials({
      subtotal,
      paymentMethod: requestedPaymentMethod,
      discountPercentage: input.discountPercentage,
    });

    if (initialPayment !== undefined && (!customerSnapshot || requestedPaymentMethod === 'mixed' || initialPayment > financials.total)) {
      throw new AppError('La venta a cuenta necesita un cliente y un anticipo válido de un solo medio', 400);
    }
    const normalizedPayments = initialPayment === 0
      ? { paymentMethod: requestedPaymentMethod, paymentBreakdown: [] }
      : normalizePaymentBreakdown({
      paymentMethod: requestedPaymentMethod,
      paymentBreakdown: input.paymentBreakdown,
      total: initialPayment ?? financials.total,
    });
    if (invoiceLetter === 'B' && financials.total >= CONSUMER_IDENTIFICATION_MINIMUM && !fiscalRecipient) {
      if (input.fiscalRecipient !== null && savedLetter === 'B') {
        fiscalRecipient = normalizeFiscalRecipient('B', customerSnapshot);
      }
      if (session && !fiscalRecipient) {
        throw new AppError('Identificá al consumidor final para emitir la Factura B por ese importe', 400);
      }
    }
    const ticketCustomer = requiresFiscalInvoice ? fiscalRecipient : customerSnapshot;

    let activeSession: ICashRegisterSession | null = null;
    const activeSessionQuery = CashRegisterSession.findOne({ businessId, status: 'open' });
    if (session) {
      activeSessionQuery.session(session);
    }
    activeSession = await activeSessionQuery;
    if (initialPayment !== undefined && initialPayment > 0 && !activeSession) {
      throw new AppError('Abrí la caja antes de registrar el anticipo', 409);
    }

    const saleCreatedAt = new Date();
    const ticketNumber = await getNextSaleTicketNumber(businessId, session);
    const ticketStatus = normalizeTicketStatus(input.printRequested ? 'ready' : 'not_requested');
    const billingStatus: BillingStatus = requiresFiscalInvoice ? 'pending' : 'not_applicable';
    const saleStatus: SaleStatus = shouldDeferOperationalImpact ? 'pending_billing' : 'completed';
    const salesOrigin = customerSnapshot ? 'customers' : 'pos';

    const sale = await salesRepository.createSale(
      {
        businessId,
        createdByUserId: userId,
        customerId: customerSnapshot?.id,
        customerSnapshot,
        salesOrigin,
        status: saleStatus,
        ticketNumber,
        subtotal: financials.subtotal,
        discountPercentage: financials.discountPercentage,
        discountAmount: financials.discountAmount,
        total: financials.total,
        invoiceType,
        paymentMethod: normalizedPayments.paymentMethod,
        paymentBreakdown: normalizedPayments.paymentBreakdown,
        initialPayment,
        clientReference: String(input.clientReference ?? '').trim() || undefined,
        cashRegisterSessionId: activeSession ? String(activeSession._id) : undefined,
        billingStatus,
        billingError: null,
        fiscalInvoice: null,
        ticketStatus,
      },
      session,
    );

    const saleId = String(sale._id);

    const ticketPayload = buildSaleTicketPayload({
      saleId,
      businessId,
      businessName: business.name,
      businessAddress: business.address,
      businessCuil: business.arcaCuil,
      taxRate: business.taxRate,
      ticketNumber,
      createdAt: saleCreatedAt,
      invoiceType,
      invoiceLetter,
      paymentMethod: normalizedPayments.paymentMethod,
      paymentBreakdown: normalizedPayments.paymentBreakdown,
      initialPayment,
      subtotal: financials.subtotal,
      discountPercentage: financials.discountPercentage,
      discountAmount: financials.discountAmount,
      total: financials.total,
      items: saleItemsPayload,
      customer: ticketCustomer,
      cashRegisterSessionId: activeSession ? String(activeSession._id) : undefined,
      billingStatus,
      billingError: null,
      fiscalInvoice: null,
    });

    sale.ticketPayload = ticketPayload;
    await sale.save(session ? { session } : undefined);

    await salesRepository.createSaleItems(
      saleItemsPayload.map((item) => ({
        saleId,
        productId: item.productId,
        productName: item.productName,
        quantity: item.quantity,
        stockDeducted: item.stockDeducted,
        stockAfterSale: item.stockAfterSale,
        price: item.price,
        vatTreatment: item.vatTreatment,
      })),
      session,
    );

    if (!shouldDeferOperationalImpact) {
      await StockMovement.insertMany(
        saleItemsPayload.filter((item) => (item.stockDeducted ?? 0) > 0).map((item) => ({
          productId: item.productId,
          businessId,
          type: 'OUT',
          quantity: item.stockDeducted,
          reason: 'SALE',
        })),
        session ? { session } : {},
      );
    }

    if (!shouldDeferOperationalImpact && activeSession) {
      const paymentTotals = paymentTotalsFromBreakdown(normalizedPayments.paymentBreakdown);
      activeSession.salesCount += 1;
      activeSession.salesTotal = roundAmount(activeSession.salesTotal + financials.total);
      activeSession.expectedCash = roundAmount(activeSession.expectedCash + paymentTotals.cash);
      activeSession.paymentTotals = mergePaymentTotals(activeSession.paymentTotals, paymentTotals);
      await activeSession.save(session ? { session } : undefined);
    }

    return {
      saleId,
      requiresOperationalConfirmation: shouldDeferOperationalImpact,
      billingAttempt:
        requiresFiscalInvoice
          ? {
              businessId,
              business,
              saleId,
              salesOrigin,
              createdAt: saleCreatedAt,
              total: financials.total,
              baseTicketPayload: ticketPayload,
            }
          : null,
    };
  }

  private async applyFiscalBilling(input: BillingAttemptInput) {
    try {
      const result = await afipBillingService.createFiscalInvoice({
        business: input.business,
        saleId: input.saleId,
        salesOrigin: input.salesOrigin,
        createdAt: input.createdAt,
        total: input.total,
        baseTicketPayload: input.baseTicketPayload,
        replaceRecipient: input.replaceRecipient,
        beforeSubmit: async () => {
          const sale = await Sale.updateOne({
            _id: input.saleId,
            businessId: input.businessId,
            status: { $ne: 'cancelled' },
            billingStatus: { $ne: 'billed' },
          }, { $set: {
            fiscalEmissionStartedAt: new Date(),
            ticketPayload: input.baseTicketPayload,
          } });
          if (!sale.matchedCount) throw new AppError('La venta ya no está disponible para facturar', 409);
        },
      });

      await salesRepository.updateSaleBilling(input.businessId, input.saleId, {
        billingStatus: result.billingStatus,
        billingError: result.billingError,
        fiscalInvoice: result.fiscalInvoice,
        salesPointCode: String(result.fiscalInvoice.pointOfSale).padStart(3, '0'),
        ticketPayload: result.ticketPayload,
        ticketStatus: 'ready',
      });

      return result;
    } catch (error) {
      const billingError = error instanceof Error ? error.message : 'Falló la conexión con ARCA';

      await salesRepository.updateSaleBilling(input.businessId, input.saleId, {
        billingStatus: 'pending',
        billingError,
        fiscalInvoice: null,
        ticketStatus: 'ready',
      });

      return {
        billingStatus: 'pending' as const,
        billingError,
        fiscalInvoice: null,
        ticketPayload: createPendingTicketPayload({
          ticketPayload: input.baseTicketPayload,
          billingError,
        }),
      };
    }
  }

  private async completePendingSaleOperationalImpactRecord(
    businessId: string,
    saleId: string,
    session?: mongoose.ClientSession | null,
  ) {
    const sale = await salesRepository.getSaleDocument(businessId, saleId, session);

    if (!sale) {
      throw new AppError('Venta no encontrada', 404);
    }

    if (normalizeSaleStatus(sale.status) !== 'pending_billing') {
      return;
    }

    if (normalizeBillingStatus(sale.billingStatus ?? null, sale.invoiceType ?? null, Boolean(sale.fiscalInvoice)) !== 'billed') {
      return;
    }

    const items = await salesRepository.getSaleItems(saleId, session);
    const stockMovements: Array<{ productId: unknown; businessId: string; type: 'OUT'; quantity: number; reason: 'SALE' }> = [];

    for (const item of items) {
      const product = await Product.findOneAndUpdate(
        {
          _id: item.productId,
          businessId,
        },
        [{ $set: { stock: { $subtract: [{ $ifNull: ['$stock', 0] }, item.quantity] } } }],
        {
          new: false,
          ...(session ? { session } : {}),
        },
      );

      if (!product) {
        throw new AppError('Factura emitida, pero no se pudo confirmar la venta porque un producto ya no existe.', 409);
      }
      item.stockDeducted = item.quantity;
      item.stockAfterSale = (product.stock ?? 0) - item.quantity;
      await item.save(session ? { session } : undefined);
      if (item.stockDeducted > 0) stockMovements.push({ productId: item.productId, businessId, type: 'OUT', quantity: item.stockDeducted, reason: 'SALE' });
    }

    if (stockMovements.length) {
      await StockMovement.insertMany(
        stockMovements,
        session ? { session } : {},
      );
    }

    const activeSessionQuery = CashRegisterSession.findOne({ businessId, status: 'open' });
    if (session) {
      activeSessionQuery.session(session);
    }
    const activeSession = await activeSessionQuery;

    if (activeSession) {
      const paymentBreakdown = getInitialBreakdown(sale);
      const paymentTotals = paymentTotalsFromBreakdown(paymentBreakdown);

      activeSession.salesCount += 1;
      activeSession.salesTotal = roundAmount(activeSession.salesTotal + Number(sale.total ?? 0));
      activeSession.expectedCash = roundAmount(activeSession.expectedCash + paymentTotals.cash);
      activeSession.paymentTotals = mergePaymentTotals(activeSession.paymentTotals, paymentTotals);
      await activeSession.save(session ? { session } : undefined);

      sale.cashRegisterSessionId = activeSession._id as typeof sale.cashRegisterSessionId;
    }

    sale.status = 'completed';
    sale.billingError = undefined;
    if (sale.ticketPayload) {
      sale.ticketPayload = {
        ...sale.ticketPayload,
        cashRegisterSessionId: activeSession ? String(activeSession._id) : null,
        billingError: null,
      };
    }
    await sale.save(session ? { session } : undefined);
  }

  private async completePendingSaleOperationalImpact(businessId: string, saleId: string) {
    const session = await mongoose.startSession();

    try {
      session.startTransaction();
      await this.completePendingSaleOperationalImpactRecord(businessId, saleId, session);
      await session.commitTransaction();
    } catch (error) {
      if (session.inTransaction()) {
        await session.abortTransaction();
      }

      if (shouldRetryWithoutTransaction(error)) {
        await this.completePendingSaleOperationalImpactRecord(businessId, saleId);
      } else {
        throw error;
      }
    } finally {
      session.endSession();
    }
  }

  async createSale(businessId: string, userId: string, input: CreateSaleInput) {
    const clientReference = String(input.clientReference ?? '').trim();
    if (clientReference) {
      const existing = await salesRepository.getSaleByClientReference(businessId, clientReference);
      if (existing) {
        if (String(existing.createdByUserId) !== userId) throw new AppError('La referencia pertenece a otra operación', 409);
        const detail = await this.getSaleDetail(businessId, String(existing._id));
        return {
          sale: detail,
          items: detail.items,
        };
      }
    }

    let createdSale: CreatedSaleRecord | null = null;
    let lastError: unknown = null;

    for (let attempt = 1; attempt <= TRANSACTION_RETRY_LIMIT; attempt += 1) {
      const session = await mongoose.startSession();

      try {
        session.startTransaction();
        createdSale = await this.createSaleRecord(businessId, userId, input, session);
        await session.commitTransaction();
        lastError = null;
        break;
      } catch (error) {
        lastError = error;

        if (session.inTransaction()) {
          await session.abortTransaction();
        }

        const duplicate = error as { code?: number; keyPattern?: { clientReference?: number } };
        if (clientReference && duplicate?.code === 11000 && duplicate.keyPattern?.clientReference) {
          const existing = await salesRepository.getSaleByClientReference(businessId, clientReference);
          if (existing) {
            if (String(existing.createdByUserId) !== userId) throw new AppError('La referencia pertenece a otra operación', 409);
            const detail = await this.getSaleDetail(businessId, String(existing._id));
            return { sale: detail, items: detail.items };
          }
        }

        if (shouldRetryWithoutTransaction(error)) {
          if (input.initialPayment !== undefined) throw new AppError('La venta a cuenta requiere MongoDB con transacciones', 503);
          if (input.customerId && input.fiscalRecipient && normalizeLegacyPaymentMethod(input.paymentMethod) !== 'cash') {
            throw new AppError('Guardar los datos fiscales con la venta requiere MongoDB con transacciones', 503);
          }
          createdSale = await this.createSaleRecord(businessId, userId, input);
          lastError = null;
          break;
        }

        if (isTransientTransactionError(error) && attempt < TRANSACTION_RETRY_LIMIT) {
          continue;
        }

        throw error;
      } finally {
        session.endSession();
      }
    }

    if (!createdSale) {
      if (lastError) {
        throw lastError;
      }

      throw new AppError('No se pudo registrar la venta', 500);
    }

    if (createdSale.billingAttempt) {
      const billingResult = await this.applyFiscalBilling(createdSale.billingAttempt);

      if (createdSale.requiresOperationalConfirmation && billingResult.billingStatus === 'billed') {
        await this.completePendingSaleOperationalImpact(businessId, createdSale.saleId);
      }
    }

    const detail = await this.getSaleDetail(businessId, createdSale.saleId);

    return {
      sale: detail,
      items: detail.items,
    };
  }

  async retrySaleBilling(businessId: string, saleId: string, selection?: SaleInvoiceSelection) {
    const [business, sale, items] = await Promise.all([
      Business.findById(businessId),
      salesRepository.getSaleDocument(businessId, saleId),
      salesRepository.getSaleItems(saleId),
    ]);

    if (!business) {
      throw new AppError('Negocio no encontrado', 404);
    }

    if (!sale) {
      throw new AppError('Venta no encontrada', 404);
    }

    if (normalizeSaleStatus(sale.status) === 'cancelled') {
      throw new AppError('No se puede facturar una venta cancelada', 400);
    }

    if (normalizeInvoiceType(String(sale.invoiceType ?? 'consumer_final')) !== 'fiscal_ticket') {
      throw new AppError('Solo se puede reintentar la facturación de tickets fiscales', 400);
    }

    const saleStatus = normalizeSaleStatus(sale.status);
    const currentBillingStatus = normalizeBillingStatus(
      sale.billingStatus ?? null,
      sale.invoiceType ?? null,
      Boolean(sale.fiscalInvoice),
    );

    if (currentBillingStatus === 'billed' && saleStatus !== 'pending_billing') {
      throw new AppError('La venta ya está facturada', 400);
    }

    if (currentBillingStatus === 'billed' && saleStatus === 'pending_billing') {
      await this.completePendingSaleOperationalImpact(businessId, saleId);
      return this.getSaleDetail(businessId, saleId);
    }

    const total = Number(sale.total ?? 0);
    const correctedRecipient = selection ? this.validateInvoiceSelection(sale, selection) : undefined;
    const subtotal = Number(sale.subtotal ?? 0) || total + Number(sale.discountAmount ?? 0);
    const discountPercentage = Number(sale.discountPercentage ?? 0);
    const discountAmount = Number(sale.discountAmount ?? 0);
    let ticketNumber = sale.ticketNumber ? Number(sale.ticketNumber) : null;

    if (!ticketNumber) {
      const session = await mongoose.startSession();

      try {
        session.startTransaction();
        ticketNumber = await getNextSaleTicketNumber(businessId, session);
        sale.ticketNumber = ticketNumber;
        await sale.save({ session });
        await session.commitTransaction();
      } catch (error) {
        if (session.inTransaction()) {
          await session.abortTransaction();
        }

        if (shouldRetryWithoutTransaction(error)) {
          ticketNumber = await getNextSaleTicketNumber(businessId);
          sale.ticketNumber = ticketNumber;
          await sale.save();
        } else {
          throw error;
        }
      } finally {
        session.endSession();
      }
    }

    const paymentMethod = normalizeLegacyPaymentMethod(String(sale.paymentMethod ?? 'cash'));
    const paymentBreakdown = getInitialBreakdown(sale);

    const saleItemsPayload: SaleItemPayload[] = items.map((item) => ({
      productId: String(item.productId),
      productName: item.productName?.trim() || 'Producto',
      quantity: item.quantity,
      price: item.price,
      vatTreatment: item.vatTreatment,
    }));
    const billingCreatedAt = new Date();
    const savedTicket = sale.ticketPayload as Partial<SaleTicketPayload> | undefined;

    const baseTicketPayload = buildSaleTicketPayload({
      saleId: String(sale._id),
      businessId,
      businessName: business.name,
      businessAddress: business.address,
      businessCuil: business.arcaCuil,
      taxRate: Number(sale.ticketPayload?.taxRate ?? business.taxRate),
      ticketNumber,
      createdAt: sale.createdAt,
      invoiceType: 'fiscal_ticket',
      invoiceLetter: selection?.invoiceLetter ?? savedTicket?.invoiceLetter,
      paymentMethod,
      paymentBreakdown,
      initialPayment: sale.initialPayment,
      subtotal,
      discountPercentage,
      discountAmount,
      total,
      items: saleItemsPayload,
      customer: selection
        ? correctedRecipient
        : savedTicket?.invoiceLetter ? savedTicket.customer : mapCustomerSnapshot(sale.customerSnapshot ?? null),
      cashRegisterSessionId: sale.cashRegisterSessionId ? String(sale.cashRegisterSessionId) : undefined,
      billingStatus: 'pending',
      billingError: sale.billingError ?? null,
      fiscalInvoice: null,
    });

    const billingResult = await this.applyFiscalBilling({
      businessId,
      business,
      saleId: String(sale._id),
      salesOrigin: sale.salesOrigin ?? (sale.customerId || sale.salesPointCode === '012' ? 'customers' : 'pos'),
      createdAt: billingCreatedAt,
      total,
      baseTicketPayload,
      replaceRecipient: Boolean(selection),
    });

    if (saleStatus === 'pending_billing' && billingResult.billingStatus === 'billed') {
      await this.completePendingSaleOperationalImpact(businessId, saleId);
    }

    return this.getSaleDetail(businessId, saleId);
  }

  private validateInvoiceSelection(sale: ISale, selection: SaleInvoiceSelection) {
    const recipient = normalizeFiscalRecipient(selection.invoiceLetter, selection.fiscalRecipient);
    if (!recipient && (Number(sale.total) >= CONSUMER_IDENTIFICATION_MINIMUM ||
        (sale.customerSnapshot?.conditionIvaReceptorId ?? 5) !== 5)) {
      throw new AppError('Esta factura requiere identificar al receptor.', 400);
    }
    return recipient;
  }

  async issueFiscalTicket(businessId: string, saleId: string, selection?: SaleInvoiceSelection) {
    const sale = await salesRepository.getSaleDocument(businessId, saleId);

    if (!sale) {
      throw new AppError('Venta no encontrada', 404);
    }

    if (normalizeSaleStatus(sale.status) === 'cancelled') {
      throw new AppError('No se puede facturar una venta cancelada', 400);
    }

    const currentInvoiceType = normalizeInvoiceType(String(sale.invoiceType ?? 'consumer_final'));
    const currentBillingStatus = normalizeBillingStatus(
      sale.billingStatus ?? null,
      sale.invoiceType ?? null,
      Boolean(sale.fiscalInvoice),
    );

    if (currentInvoiceType === 'fiscal_ticket' && currentBillingStatus === 'billed') {
      throw new AppError('La venta ya está facturada', 400);
    }

    if (selection) this.validateInvoiceSelection(sale, selection);

    if (currentInvoiceType !== 'fiscal_ticket') {
      await Sale.updateOne({
        _id: saleId,
        businessId,
        source: { $ne: 'dsi' },
        invoiceType: { $ne: 'fiscal_ticket' },
        status: { $ne: 'cancelled' },
      }, {
        $set: {
          invoiceType: 'fiscal_ticket',
          billingStatus: 'pending',
          billingError: null,
          fiscalInvoice: null,
          ...(sale.ticketPayload && {
            'ticketPayload.invoiceType': 'fiscal_ticket',
            'ticketPayload.billingStatus': 'pending',
            'ticketPayload.billingError': null,
            'ticketPayload.fiscalInvoice': null,
          }),
        },
      });
    }

    const defaultSelection: SaleInvoiceSelection | undefined = currentInvoiceType !== 'fiscal_ticket' &&
      (sale.customerSnapshot?.conditionIvaReceptorId ?? 5) === 5 &&
      Number(sale.total) < CONSUMER_IDENTIFICATION_MINIMUM
      ? { invoiceLetter: 'B', fiscalRecipient: null }
      : undefined;
    return this.retrySaleBilling(businessId, saleId, selection ?? defaultSelection);
  }

  async issueCreditNote(businessId: string, saleId: string, reason: string) {
    const sale = await salesRepository.getSaleDocument(businessId, saleId);
    if (!sale) throw new AppError('Venta no encontrada', 404);
    if (!canCreditInvoice(sale.fiscalInvoice)) {
      throw new AppError('La venta debe tener una factura autorizada por ARCA', 400);
    }
    const canonicalSaleId = String(sale._id);
    const operationKey = creditNoteOperationKey(canonicalSaleId);
    const approved = await ArcaAttempt.exists({ operationKey, state: 'approved' });
    if (!approved) {
      const business = await Business.findById(businessId);
      if (!business) throw new AppError('Comercio no encontrado', 404);
      await afipBillingService.createCreditNote(business, canonicalSaleId, sale.fiscalInvoice, reason);
    }
    return this.getSaleDetail(businessId, saleId);
  }

  async listSales(businessId: string, limit = 100, ids?: mongoose.Types.ObjectId[]) {
    const rows = await salesRepository.listSales(businessId, limit, ids);
    const sessionIds = rows
      .map((row) => row.cashRegisterSessionId)
      .filter(Boolean)
      .map((value) => String(value));

    const sessions = sessionIds.length
      ? await CashRegisterSession.find({ _id: { $in: sessionIds } })
      : [];

    const sessionMap = new Map(sessions.map((session) => [String(session._id), session]));
    const userIds = new Set<string>();

    for (const row of rows) {
      if (row.createdByUserId) {
        userIds.add(String(row.createdByUserId));
      }
    }

    for (const session of sessions) {
      if (session.openedByUserId) {
        userIds.add(String(session.openedByUserId));
      }
    }

    const users = userIds.size
      ? await User.find({ _id: { $in: [...userIds] } }).select('name email')
      : [];
    const userMap = new Map(users.map((user) => [String(user._id), user]));

    return rows.map((row) =>
      mapSaleSummaryRow({
        row,
        sessionMap,
        userMap,
      }),
    );
  }

  async getSaleDetail(businessId: string, saleId: string) {
    const sale = await salesRepository.getSaleDocument(businessId, saleId);

    if (!sale) {
      throw new AppError('Venta no encontrada', 404);
    }

    const [items, cashRegisterSession, creditNoteAttempt] = await Promise.all([
      salesRepository.getSaleItems(saleId),
      sale.cashRegisterSessionId
        ? CashRegisterSession.findOne({ _id: sale.cashRegisterSessionId, businessId })
        : null,
      canCreditInvoice(sale.fiscalInvoice)
        ? ArcaAttempt.findOne({ operationKey: creditNoteOperationKey(String(sale._id)), current: true })
            .select('invoice creditNoteReason state').lean()
        : null,
    ]);
    const sellerUserId = sale.createdByUserId
      ? String(sale.createdByUserId)
      : cashRegisterSession?.openedByUserId
        ? String(cashRegisterSession.openedByUserId)
        : null;
    const sellerUser = sellerUserId ? await User.findById(sellerUserId).select('name email') : null;

    const paymentMethod = normalizeLegacyPaymentMethod(String(sale.paymentMethod ?? 'cash'));
    const paymentBreakdown = getInitialBreakdown(sale);

    const productIds = items.map((item) => item.productId);
    const products = productIds.length
      ? await Product.find({ _id: { $in: productIds } }).select('name barcode')
      : [];
    const productMap = new Map(products.map((product) => [String(product._id), product]));

    const detailItems = items.map((item) => {
      const product = productMap.get(String(item.productId));
      return {
        id: String(item._id),
        productId: String(item.productId),
        name: item.productName || product?.name || 'Producto eliminado',
        barcode: product?.barcode || '',
        stockAfterSale: item.stockAfterSale,
        quantity: item.quantity,
        price: item.price,
        total: roundAmount(item.quantity * item.price),
      };
    });

    return {
      id: String(sale._id),
      status: normalizeSaleStatus(sale.status),
      ticketNumber: sale.ticketNumber == null ? null : Number(sale.ticketNumber),
      subtotal: Number(sale.subtotal ?? 0) || detailItems.reduce((sum, item) => sum + item.total, 0),
      discountPercentage: Number(sale.discountPercentage ?? 0),
      discountAmount: Number(sale.discountAmount ?? 0),
      total: Number(sale.total ?? 0),
      createdAt: sale.createdAt,
      invoiceType: normalizeInvoiceType(String(sale.invoiceType ?? 'consumer_final')),
      paymentMethod,
      paymentBreakdown,
      itemCount: detailItems.reduce((sum, item) => sum + item.quantity, 0),
      ticketStatus: normalizeTicketStatus(String(sale.ticketStatus ?? 'not_requested')),
      billingStatus: normalizeBillingStatus(
        sale.billingStatus ?? null,
        sale.invoiceType ?? null,
        Boolean(sale.fiscalInvoice),
      ),
      billingError: sale.billingError ?? null,
      fiscalInvoice: (sale.fiscalInvoice as FiscalInvoice | null | undefined) ?? null,
      creditNote: creditNoteAttempt?.invoice
        ? { ...creditNoteAttempt.invoice, reason: creditNoteAttempt.creditNoteReason ?? '' }
        : null,
      creditNotePending: creditNoteAttempt?.state === 'pending',
      creditNoteReason: creditNoteAttempt?.creditNoteReason,
      soldBy: mapUserSummary(sellerUser),
      customer: mapCustomerSnapshot(sale.customerSnapshot ?? null),
      cashRegisterSession: cashRegisterSession ? mapSessionSummary(cashRegisterSession) : null,
      ticketPayload: sale.ticketPayload ?? null,
      initialPayment: sale.initialPayment ?? null,
      accountReceipts: sale.accountReceipts ?? [],
      items: detailItems,
    };
  }

  async recordAccountReceipt(businessId: string, userId: string, saleId: string, input: {
    reference: string; method: SinglePaymentMethod; amount: number;
  }) {
    const amount = roundAmount(input.amount);
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const sale = await Sale.findOne({ _id: saleId, businessId, source: { $ne: 'dsi' }, status: 'completed' }).session(session);
        if (!sale || sale.initialPayment === undefined) throw new AppError('Venta a cuenta no encontrada', 404);
        const receipts = sale.accountReceipts ?? [];
        const recorded = receipts.find(receipt => receipt.reference === input.reference);
        if (recorded) {
          if (recorded.amount !== amount || recorded.method !== input.method) throw new AppError('El identificador ya corresponde a otro cobro', 409);
          return;
        }
        const paid = receipts.reduce((sum, receipt) => sum + receipt.amount, sale.initialPayment);
        if (amount <= 0 || amount > roundAmount(sale.total - paid)) throw new AppError('El importe supera el saldo pendiente o es inválido', 400);
        const cash = await CashRegisterSession.findOne({ businessId, status: 'open' }).session(session);
        if (!cash) throw new AppError('Abrí la caja antes de registrar el cobro', 409);
        receipts.push({
          reference: input.reference, method: input.method, amount,
          sessionId: cash._id as mongoose.Types.ObjectId, userId: new mongoose.Types.ObjectId(userId), createdAt: new Date(),
        });
        sale.accountReceipts = receipts;
        cash.paymentTotals = mergePaymentTotals(cash.paymentTotals, { [input.method]: amount });
        if (input.method === 'cash') cash.expectedCash = roundAmount(cash.expectedCash + amount);
        await sale.save({ session });
        await cash.save({ session });
      });
    } finally {
      await session.endSession();
    }
    return this.getSaleDetail(businessId, saleId);
  }

  async deleteSale(businessId: string, saleId: string) {
    const session = await mongoose.startSession();

    try {
      session.startTransaction();

      const sale = await salesRepository.getSaleDocument(businessId, saleId, session);
      if (!sale) {
        throw new AppError('Venta no encontrada', 404);
      }
      if (sale.fiscalEmissionStartedAt) {
        const attempt = await ArcaAttempt.exists({ operationKey: `sale:${saleId}`, current: true }).session(session);
        if (attempt) throw new AppError('La venta tiene una emisión fiscal registrada. Conciliá el comprobante antes de revertirla.', 409);
      }
      if (sale.accountReceipts?.length || sale.fiscalInvoice?.cae) {
        throw new AppError('La venta tiene cobros o un comprobante fiscal. Requiere una reversión registrada.', 409);
      }
      const items = await salesRepository.getSaleItems(saleId, session);

      if (sale.cashRegisterSessionId) {
        const cashSession = await CashRegisterSession.findOne({
          _id: sale.cashRegisterSessionId,
          businessId,
        }).session(session);

        if (cashSession) {
          const paymentBreakdown = getInitialBreakdown(sale);

          cashSession.salesCount = Math.max(0, Number(cashSession.salesCount ?? 0) - 1);
          cashSession.salesTotal = roundAmount(
            Math.max(0, Number(cashSession.salesTotal ?? 0) - Number(sale.total ?? 0)),
          );

          for (const entry of paymentBreakdown) {
            const current = Number(cashSession.paymentTotals?.[entry.method] ?? 0);
            cashSession.paymentTotals[entry.method] = roundAmount(
              Math.max(0, current - Number(entry.amount ?? 0)),
            );
          }

          const cashAllocation = paymentBreakdown.find((entry) => entry.method === 'cash');
          if (cashAllocation) {
            cashSession.expectedCash = roundAmount(
              Math.max(0, Number(cashSession.expectedCash ?? 0) - Number(cashAllocation.amount ?? 0)),
            );
          }

          if (cashSession.status === 'closed' && cashSession.actualCash != null) {
            cashSession.difference = roundAmount(Number(cashSession.actualCash) - Number(cashSession.expectedCash));
          }

          await cashSession.save({ session });
        }
      }

      if (items.length) {
        const restoredItems = items.map((item) => ({ item, quantity: item.stockDeducted ?? (sale.status === 'pending_billing' ? 0 : item.quantity) })).filter(({ quantity }) => quantity > 0);
        for (const { item, quantity } of restoredItems) {
          await Product.updateOne(
            { _id: item.productId, businessId },
            { $inc: { stock: quantity } },
            { session },
          );
        }

        if (restoredItems.length) await StockMovement.insertMany(
          restoredItems.map(({ item, quantity }) => ({
            productId: item.productId,
            businessId,
            type: 'IN',
            quantity,
            reason: 'ADJUSTMENT',
          })),
          { session },
        );
      }

      await Sale.deleteOne({ _id: sale._id, businessId }).session(session);
      await salesRepository.deleteSaleItems(String(sale._id), session);

      await session.commitTransaction();
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      await session.endSession();
    }
  }
}

export const salesService = new SalesService();
