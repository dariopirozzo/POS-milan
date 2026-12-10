import { Request, Response } from 'express';
import { salesHistoryService } from '../services/sales-history.service';
import { salesService } from '../services/sales.service';
import { asyncHandler } from '../utils/asyncHandler';
import { AppError } from '../utils/appError';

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
  res.status(200).json(result);
});

export const getSaleDetail = asyncHandler(async (req: Request, res: Response) => {
  const { businessId } = assertUserBusiness(req);
  const result = await salesService.getSaleDetail(businessId, req.params.id);
  res.status(200).json(result);
});

export const retrySaleBilling = asyncHandler(async (req: Request, res: Response) => {
  const { businessId } = assertUserBusiness(req);
  const result = await salesService.retrySaleBilling(businessId, req.params.id);
  res.status(200).json(result);
});

export const issueFiscalTicket = asyncHandler(async (req: Request, res: Response) => {
  const { businessId } = assertUserBusiness(req);
  const selection = req.body?.invoiceLetter ? req.body : undefined;
  const result = await salesService.issueFiscalTicket(businessId, req.params.id, selection);
  res.status(200).json(result);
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
  res.json(await salesHistoryService.list(businessId, String(req.query.from), String(req.query.to), Number(req.query.page ?? 1), 12));
});

export const getHistoricalSale = asyncHandler(async (req: Request, res: Response) => {
  res.json(await salesHistoryService.getLegacy(assertUserBusiness(req).businessId, Number(req.params.id)));
});

export const issueHistoricalCreditNote = asyncHandler(async (req: Request, res: Response) => {
  const { businessId } = assertUserBusiness(req);
  res.json(await salesHistoryService.issueLegacyCreditNote(businessId, Number(req.params.id), req.body.reason));
});
