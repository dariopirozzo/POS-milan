import { Request, Response } from 'express';
import { listCashHistory, getHistoricalShift } from '../services/cash-history.service';
import { cashRegisterService } from '../services/cash-register.service';
import { asyncHandler } from '../utils/asyncHandler';
import { AppError } from '../utils/appError';

function assertUser(req: Request) {
  const businessId = req.user?.businessId;
  const userId = req.user?.userId;

  if (!businessId || !userId) {
    throw new AppError('Unauthorized', 401);
  }

  return { businessId, userId };
}

export const getCashRegisterOverview = asyncHandler(async (req: Request, res: Response) => {
  const { businessId } = assertUser(req);
  const result = await cashRegisterService.getOverview(businessId);
  const current = result.currentSession;
  res.json(req.user?.role === 'employee' ? { currentSession: current && { id: current.id, status: current.status } } : result);
});

export const openCashRegister = asyncHandler(async (req: Request, res: Response) => {
  const { businessId, userId } = assertUser(req);
  const openingCash = Number(req.body?.openingCash ?? 0);
  const trigger = req.body?.trigger === 'automatic' ? 'automatic' : 'manual';
  const result = await cashRegisterService.openSession(businessId, userId, openingCash, {
    trigger,
  });
  res.status(201).json(req.user?.role === 'employee' ? { id: result.id, status: result.status } : result);
});

export const closeCashRegister = asyncHandler(async (req: Request, res: Response) => {
  const { businessId, userId } = assertUser(req);
  const rawActualCash = req.body?.actualCash;
  const actualCash = rawActualCash == null ? undefined : Number(rawActualCash);
  if (req.user?.role === 'employee' && actualCash === undefined) throw new AppError('Ingresá el efectivo contado', 400);
  const result = await cashRegisterService.closeSession(businessId, req.params.id, userId, actualCash);
  res.json(req.user?.role === 'employee' ? { id: result.id, status: result.status } : result);
});

export const registerSupplierPayment = asyncHandler(async (req: Request, res: Response) => {
  const { businessId, userId } = assertUser(req);
  const result = await cashRegisterService.registerSupplierPayment(businessId, req.params.id, userId, {
    supplierName: req.body?.supplierName,
    amount: Number(req.body?.amount ?? 0),
    paymentMethod: req.body?.paymentMethod,
    note: req.body?.note,
  });
  res.status(200).json(result);
});

export const updateSupplierPayment = asyncHandler(async (req: Request, res: Response) => {
  const { businessId, userId } = assertUser(req);
  const result = await cashRegisterService.updateSupplierPayment(
    businessId,
    req.params.id,
    req.params.paymentId,
    userId,
    {
      supplierName: req.body?.supplierName,
      amount: Number(req.body?.amount ?? 0),
      paymentMethod: req.body?.paymentMethod,
      note: req.body?.note,
    },
  );
  res.status(200).json(result);
});

export const deleteSupplierPayment = asyncHandler(async (req: Request, res: Response) => {
  const { businessId } = assertUser(req);
  const result = await cashRegisterService.deleteSupplierPayment(
    businessId,
    req.params.id,
    req.params.paymentId,
  );
  res.status(200).json(result);
});

export const getCashRegisterSummaryByRange = asyncHandler(async (req: Request, res: Response) => {
  const { businessId } = assertUser(req);
  const from = String(req.query.from ?? '');
  const to = String(req.query.to ?? '');
  const result = await cashRegisterService.getSummaryByRange(businessId, from, to);
  res.status(200).json(result);
});

export const getCashRegisterMonthlySummary = asyncHandler(async (req: Request, res: Response) => {
  const { businessId } = assertUser(req);
  const year = Number(req.query.year ?? 0);
  const month = Number(req.query.month ?? 0);
  const result = await cashRegisterService.getMonthlySummary(businessId, year, month);
  res.status(200).json(result);
});

export const listCashRegisterClosures = asyncHandler(async (req: Request, res: Response) => {
  const { businessId } = assertUser(req);
  const limit = req.query.limit ? Number(req.query.limit) : 100;
  const result = await cashRegisterService.listClosures(businessId, limit);
  res.status(200).json(result);
});

export const getCashRegisterClosureDetail = asyncHandler(async (req: Request, res: Response) => {
  const { businessId } = assertUser(req);
  const result = await cashRegisterService.getClosureDetail(businessId, req.params.id);
  res.status(200).json(result);
});

export const deleteCashRegisterClosure = asyncHandler(async (req: Request, res: Response) => {
  const { businessId } = assertUser(req);
  await cashRegisterService.deleteClosure(businessId, req.params.id);
  res.status(204).send();
});


export const listCashRegisterHistory = asyncHandler(async (req: Request, res: Response) => {
  const { businessId } = assertUser(req);
  res.json(await listCashHistory(businessId, String(req.query.from), String(req.query.to), Number(req.query.page ?? 1)));
});

export const getHistoricalCashRegisterShift = asyncHandler(async (req: Request, res: Response) => {
  const { businessId } = assertUser(req);
  res.json(await getHistoricalShift(businessId, Number(req.params.id)));
});
