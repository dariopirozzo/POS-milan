import { ClientSession, Types } from 'mongoose';
import { Sale, type ISaleCustomerSnapshot } from '../models/Sale';
import type { VatTreatment } from '../models/Product';
import { SaleItem } from '../models/SaleItem';

export class SalesRepository {
  async createSale(
    data: {
      businessId: string;
      createdByUserId?: string;
      customerId?: string;
      customerSnapshot?: ISaleCustomerSnapshot | null;
      salesOrigin?: 'pos' | 'customers';
      salesPointCode?: string;
      status?: 'completed' | 'pending_billing' | 'cancelled';
      ticketNumber?: number;
      subtotal: number;
      discountPercentage: number;
      discountAmount: number;
      total: number;
      invoiceType: 'consumer_final' | 'fiscal_ticket';
      paymentMethod: 'cash' | 'transfer' | 'credit_card' | 'debit_card' | 'mixed';
      paymentBreakdown: Array<{ method: 'cash' | 'transfer' | 'credit_card' | 'debit_card'; amount: number }>;
      initialPayment?: number;
      clientReference?: string;
      cashRegisterSessionId?: string;
      billingStatus: 'not_applicable' | 'pending' | 'billed';
      billingError?: string | null;
      fiscalInvoice?: Record<string, unknown> | null;
      ticketStatus: 'not_requested' | 'ready' | 'printed';
      ticketPayload?: Record<string, unknown>;
    },
    session?: ClientSession | null
  ) {
    const payload = {
      businessId: data.businessId,
      createdByUserId: data.createdByUserId,
      customerId: data.customerId,
      customerSnapshot: data.customerSnapshot ?? undefined,
      salesOrigin: data.salesOrigin,
      salesPointCode: data.salesPointCode,
      status: data.status ?? 'completed',
      ticketNumber: data.ticketNumber,
      subtotal: data.subtotal,
      discountPercentage: data.discountPercentage,
      discountAmount: data.discountAmount,
      total: data.total,
      invoiceType: data.invoiceType,
      paymentMethod: data.paymentMethod,
      paymentBreakdown: data.paymentBreakdown,
      initialPayment: data.initialPayment,
      clientReference: data.clientReference,
      cashRegisterSessionId: data.cashRegisterSessionId,
      billingStatus: data.billingStatus,
      billingError: data.billingError ?? undefined,
      fiscalInvoice: data.fiscalInvoice ?? undefined,
      ticketStatus: data.ticketStatus,
      ticketPayload: data.ticketPayload,
    };

    if (session) {
      const [sale] = await Sale.create([payload], { session });
      return sale;
    }

    return Sale.create(payload);
  }

  async createSaleItems(
    items: Array<{
      saleId: string;
      productId: string;
      productName?: string;
      quantity: number;
      stockDeducted?: number;
      stockAfterSale?: number;
      price: number;
      vatTreatment?: VatTreatment | null;
    }>,
    session?: ClientSession | null
  ) {
    if (session) {
      return SaleItem.insertMany(items, { session });
    }

    return SaleItem.insertMany(items);
  }

  async listSales(businessId: string, limit = 100, ids?: Types.ObjectId[]) {
    return Sale.aggregate([
      {
        $match: {
          businessId: new Types.ObjectId(businessId),
          source: { $ne: 'dsi' },
          ...(ids ? { _id: { $in: ids } } : {}),
        },
      },
      { $sort: { createdAt: -1, _id: -1 } },
      { $limit: limit },
      {
        $lookup: {
          from: 'saleitems',
          localField: '_id',
          foreignField: 'saleId',
          as: 'saleItems',
        },
      },
      {
        $project: {
          _id: 1,
          status: 1,
          subtotal: 1,
          discountPercentage: 1,
          discountAmount: 1,
          total: 1,
          createdAt: 1,
          invoiceType: 1,
          paymentMethod: 1,
          paymentBreakdown: 1,
          initialPayment: 1,
          salesOrigin: 1,
          salesPointCode: 1,
          createdByUserId: 1,
          customerId: 1,
          customerSnapshot: 1,
          ticketNumber: 1,
          cashRegisterSessionId: 1,
          billingStatus: 1,
          billingError: 1,
          fiscalInvoice: 1,
          ticketStatus: 1,
          ticketPayload: 1,
          itemCount: { $sum: '$saleItems.quantity' },
        },
      },
    ]);
  }

  async getSaleDocument(businessId: string, saleId: string, session?: ClientSession | null) {
    const query = Sale.findOne({ _id: saleId, businessId, source: { $ne: 'dsi' } });

    if (session) {
      query.session(session);
    }

    return query;
  }

  async getSaleByClientReference(businessId: string, clientReference: string) {
    return Sale.findOne({ businessId, clientReference });
  }

  async updateSaleBilling(
    businessId: string,
    saleId: string,
    data: {
      billingStatus: 'not_applicable' | 'pending' | 'billed';
      billingError?: string | null;
      fiscalInvoice?: Record<string, unknown> | null;
      salesPointCode?: string;
      ticketPayload?: Record<string, unknown>;
      ticketStatus?: 'not_requested' | 'ready' | 'printed';
      status?: 'completed' | 'pending_billing' | 'cancelled';
    }
  ) {
    return Sale.findOneAndUpdate(
      {
        _id: saleId,
        businessId,
        source: { $ne: 'dsi' },
        ...(data.billingStatus === 'pending' ? { billingStatus: { $ne: 'billed' } } : {}),
      },
      {
        $set: {
          billingStatus: data.billingStatus,
          billingError: data.billingError ?? null,
          fiscalInvoice: data.fiscalInvoice ?? null,
          ...(data.salesPointCode ? { salesPointCode: data.salesPointCode } : {}),
          ...(data.ticketPayload ? { ticketPayload: data.ticketPayload } : {}),
          ...(data.ticketStatus ? { ticketStatus: data.ticketStatus } : {}),
          ...(data.status ? { status: data.status } : {}),
        },
      },
      { new: true }
    );
  }

  async getSaleItems(saleId: string, session?: ClientSession | null) {
    const query = SaleItem.find({ saleId }).sort({ createdAt: 1 });

    if (session) {
      query.session(session);
    }

    return query;
  }

  async deleteSaleItems(saleId: string, session?: ClientSession | null) {
    const query = SaleItem.deleteMany({ saleId });
    if (session) {
      query.session(session);
    }
    return query;
  }

  async sumSalesByDateRange(businessId: string, from: Date, to: Date) {
    const [result] = await Sale.aggregate([
      {
        $match: {
          businessId: new Types.ObjectId(businessId),
          source: { $ne: 'dsi' },
          $or: [{ status: 'completed' }, { status: { $exists: false } }],
          createdAt: { $gte: from, $lte: to },
        },
      },
      {
        $group: {
          _id: null,
          total: { $sum: '$total' },
          count: { $sum: 1 },
        },
      },
    ]);

    return {
      total: result?.total || 0,
      count: result?.count || 0,
    };
  }
}

export const salesRepository = new SalesRepository();
