import { Request, Response } from 'express';
import { purchasesService } from '../services/purchases.service';
import { asyncHandler } from '../utils/asyncHandler';
import { AppError } from '../utils/appError';

function assertUserBusiness(req: Request) {
  const businessId = req.user?.businessId;
  if (!businessId) throw new AppError('Unauthorized', 401);
  return businessId;
}

export const createPurchase = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const result = await purchasesService.createPurchase(businessId, req.body);
  res.status(201).json(result);
});
