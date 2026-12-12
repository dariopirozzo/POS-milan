import { Request, Response } from 'express';
import { salesHistoryService } from '../services/sales-history.service';
import { salesService } from '../services/sales.service';
import { asyncHandler } from '../utils/asyncHandler';
import { AppError } from '../utils/appError';

import { CONSUMER_IDENTIFICATION_MINIMUM } from '../utils/fiscal-recipient';

import { Sale } from '../models/Sale';

export const listOperationalSales = asyncHandler(async (req, res) => {
  const { businessId } = assertUserBusiness(req);
  const size = 25;
  const rows = await Sale.find({ businessId, source: { $ne: 'dsi' } })
    .select('ticketNumber status createdAt billingStatus').sort({ createdAt: -1, _id: -1 })
    .skip((Number(req.query.page) - 1) * size).limit(size + 1).lean();
  res.json({ items: rows.slice(0, size).map(({ _id, ...sale }) => ({ id: String(_id), ...sale })), hasMore: rows.length > size });
});

function employeeSale(sale: Awaited<ReturnType<typeof salesService.listSales>>[number]) {
  return {
    id: sale.id, status: sale.status, ticketNumber: sale.ticketNumber,
    createdAt: sale.createdAt, billingStatus: sale.billingStatus, invoiceType: sale.invoiceType,
    billingError: /\b(?:10015|10017|10063|10243)\b|(?:CUIT|DNI) del receptor inválido/i.test(sale.billingError ?? '')
      ? 'DNI del receptor inválido' : null,
    requiresIdentification: sale.total >= CONSUMER_IDENTIFICATION_MINIMUM,
  };
}

function assertUserBusiness(req: Request) {
  const businessId = req.user?.businessId;
  const userId = req.user?.userId;

  if (!businessId || !userId) throw new AppError('Unauthorized', 401);

  return { businessId, userId };
}

export const createSale = asyncHandler(async (req: Request, res: Response) => {
  const { businessId, userId } = assertUserBusiness(req);
  const result = await salesService.createSale(businessId, userId, req.body);
  res.status(201).json(result);
});

export const listSales = asyncHandler(async (req: Request, res: Response) => {
  const { businessId } = assertUserBusiness(req);
  const limit = req.query.limit ? Number(req.query.limit) : 100;
  const result = await salesService.listSales(businessId, limit);
  res.json(req.user?.role === 'employee' ? result.map(employeeSale) : result);
});

export const getSaleDetail = asyncHandler(async (req: Request, res: Response) => {
  const { businessId } = assertUserBusiness(req);
  const result = await salesService.getSaleDetail(businessId, req.params.id);
  if (req.user?.role === 'employee') {
    res.json({
      ...employeeSale(result),
      paymentMethod: result.paymentMethod,
      soldBy: result.soldBy && { name: result.soldBy.name },
      discountPercentage: result.discountPercentage,
      hasCustomer: Boolean(result.customer),
      fiscalReference: result.fiscalInvoice && {
        voucherNumber: result.fiscalInvoice.voucherNumber,
        cae: result.fiscalInvoice.cae,
      },
      items: result.items.map(({ id, name, quantity }) => ({ id, name, quantity })),
    });
    return;
  }
  res.json(result);
});

export const reprintSale = asyncHandler(async (req: Request, res: Response) => {
  const sale = await salesService.getSaleDetail(assertUserBusiness(req).businessId, req.params.id);
  const { id, createdAt, ticketNumber, ticketPayload, items, customer, fiscalInvoice, invoiceType, billingStatus,
    total, subtotal, discountAmount, discountPercentage, paymentMethod, paymentBreakdown, initialPayment } = sale;
  res.set('Cache-Control', 'no-store').json({ id, createdAt, ticketNumber, ticketPayload, items, customer, fiscalInvoice,
    invoiceType, billingStatus, total, subtotal, discountAmount, discountPercentage, paymentMethod, paymentBreakdown, initialPayment });
});

export const retrySaleBilling = asyncHandler(async (req: Request, res: Response) => {
  const { businessId } = assertUserBusiness(req);
  const result = await salesService.retrySaleBilling(businessId, req.params.id);
  res.json(req.user?.role === 'employee' ? employeeSale(result) : result);
});

export const issueFiscalTicket = asyncHandler(async (req: Request, res: Response) => {
  const { businessId } = assertUserBusiness(req);
  const selection = req.body?.invoiceLetter ? req.body : undefined;
  const result = await salesService.issueFiscalTicket(businessId, req.params.id, selection);
  res.json(req.user?.role === 'employee' ? employeeSale(result) : result);
});

export const deleteSale = asyncHandler(async (req: Request, res: Response) => {
  const { businessId } = assertUserBusiness(req);
  await salesService.deleteSale(businessId, req.params.id);
  res.status(204).send();
});

export const issueCreditNote = asyncHandler(async (req: Request, res: Response) => {
  const { businessId } = assertUserBusiness(req);
  const sale = await salesService.issueCreditNote(businessId, req.params.id, req.body.reason);
  res.json(sale);
});

export const recordAccountReceipt = asyncHandler(async (req: Request, res: Response) => {
  const { businessId, userId } = assertUserBusiness(req);
  res.json(await salesService.recordAccountReceipt(businessId, userId, req.params.id, req.body));
});


export const listSalesHistory = asyncHandler(async (req: Request, res: Response) => {
  const { businessId } = assertUserBusiness(req);
  const employee = req.user?.role === 'employee';
  const history = await salesHistoryService.list(
    businessId, String(req.query.from), String(req.query.to), Number(req.query.page ?? 1), 12, !employee,
  );
  if (!employee) {
    res.json(history);
    return;
  }
  res.json({
    total: history.total,
    items: history.items.flatMap(sale => {
      if (!sale || 'historical' in sale) return [];
      return [{
        ...employeeSale(sale),
        itemCount: sale.itemCount,
        paymentMethod: sale.paymentMethod,
        paymentMethodCount: sale.paymentBreakdown.length,
        customer: sale.customer && { name: sale.customer.name },
        soldBy: sale.soldBy && { name: sale.soldBy.name },
      }];
    }),
  });
});

export const getHistoricalSale = asyncHandler(async (req: Request, res: Response) => {
  res.json(await salesHistoryService.getLegacy(assertUserBusiness(req).businessId, Number(req.params.id)));
});

export const issueHistoricalCreditNote = asyncHandler(async (req: Request, res: Response) => {
  const { businessId } = assertUserBusiness(req);
  res.json(await salesHistoryService.issueLegacyCreditNote(businessId, Number(req.params.id), req.body.reason));
});
