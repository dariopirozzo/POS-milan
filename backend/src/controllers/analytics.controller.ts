import { Request, Response } from 'express';
import { analyticsService } from '../services/analytics.service';
import { asyncHandler } from '../utils/asyncHandler';
import { AppError } from '../utils/appError';

function assertUserBusiness(req: Request) {
  const businessId = req.user?.businessId;
  if (!businessId) throw new AppError('Unauthorized', 401);
  return businessId;
}

export const getTopProducts = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const limit = req.query.limit ? Number(req.query.limit) : 10;
  const result = await analyticsService.getTopProducts(businessId, limit);
  res.status(200).json(result);
});

export const getDashboardRankings = asyncHandler(async (req: Request, res: Response) => {
  const result = await analyticsService.getDashboardRankings(assertUserBusiness(req));
  res.status(200).json(result);
});

export const getLowStockCount = asyncHandler(async (req: Request, res: Response) => {
  const result = await analyticsService.getLowStockCount(assertUserBusiness(req));
  res.status(200).json(result);
});

export const getSalesToday = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const result = await analyticsService.getSalesToday(businessId);
  res.status(200).json(result);
});

export const getSalesMonth = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const result = await analyticsService.getSalesMonth(businessId);
  res.status(200).json(result);
});

export const getSalesByDay = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const days = req.query.days ? Number(req.query.days) : 7;
  const result = await analyticsService.getSalesByDay(businessId, days);
  res.status(200).json(result);
});

export const getProfitProducts = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const limit = req.query.limit ? Number(req.query.limit) : 10;
  const result = await analyticsService.getProfitProducts(businessId, limit);
  res.status(200).json(result);
});

export const getSalesForecast = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const result = await analyticsService.getSalesForecastNextWeek(businessId);
  res.status(200).json(result);
});

export const getPriceRecommendations = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const result = await analyticsService.getPriceRecommendations(businessId);
  res.status(200).json(result);
});

export const getBusinessAlerts = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const result = await analyticsService.getBusinessAlerts(businessId);
  res.status(200).json(result);
});

export const getSalesInsightsByRange = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const from = String(req.query.from ?? '');
  const to = String(req.query.to ?? '');
  const result = await analyticsService.getSalesInsightsByRange(businessId, from, to);
  res.status(200).json(result);
});
