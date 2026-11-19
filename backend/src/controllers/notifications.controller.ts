import { Request, Response } from 'express';
import { notificationsService } from '../services/notifications.service';
import { asyncHandler } from '../utils/asyncHandler';
import { AppError } from '../utils/appError';

function assertBusiness(req: Request) {
  const businessId = req.user?.businessId;
  const userId = req.user?.userId;

  if (!businessId || !userId) {
    throw new AppError('Unauthorized', 401);
  }

  return { businessId, userId };
}

export const getNotifications = asyncHandler(async (req: Request, res: Response) => {
  const { businessId, userId } = assertBusiness(req);
  const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined;
  const result = await notificationsService.getNotifications(businessId, userId, limit);
  res.status(200).json(result);
});

export const dismissNotification = asyncHandler(async (req: Request, res: Response) => {
  const { businessId, userId } = assertBusiness(req);
  const result = await notificationsService.dismissNotification(
    businessId,
    userId,
    req.body.notificationId,
  );
  res.status(200).json(result);
});

export const createDeveloperMessage = asyncHandler(async (req: Request, res: Response) => {
  const result = await notificationsService.createDeveloperMessage(req.body);
  res.status(201).json(result);
});
