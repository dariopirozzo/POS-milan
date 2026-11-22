import { Request, Response } from 'express';
import { settingsService } from '../services/settings.service';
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

export const getSettings = asyncHandler(async (req: Request, res: Response) => {
  const { businessId, userId } = assertUser(req);
  const result = await settingsService.getSettings(userId, businessId);
  res.status(200).json(result);
});

export const updateProfile = asyncHandler(async (req: Request, res: Response) => {
  const { businessId, userId } = assertUser(req);
  const result = await settingsService.updateProfile(userId, businessId, req.body);
  res.status(200).json(result);
});

export const changePassword = asyncHandler(async (req: Request, res: Response) => {
  const { businessId, userId } = assertUser(req);
  const result = await settingsService.changePassword(userId, businessId, req.body);
  res.status(200).json(result);
});

export const updateBusiness = asyncHandler(async (req: Request, res: Response) => {
  const { businessId, userId } = assertUser(req);
  const result = await settingsService.updateBusiness(userId, businessId, req.body);
  res.status(200).json(result);
});

export const createAfipTestTicket = asyncHandler(async (req: Request, res: Response) => {
  const { businessId, userId } = assertUser(req);
  const result = await settingsService.createAfipTestTicket(userId, businessId, req.body.reference);
  res.status(201).json(result);
});

export const diagnoseArca = asyncHandler(async (req: Request, res: Response) => {
  const { businessId, userId } = assertUser(req);
  const result = await settingsService.diagnoseArca(userId, businessId);
  res.status(200).json(result);
});
