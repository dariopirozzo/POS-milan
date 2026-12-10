import { Router } from 'express';
import { z } from 'zod';
import {
  getBusinessAlerts,
  getDashboardRankings,
  getLowStockCount,
  getPriceRecommendations,
  getProfitProducts,
  getSalesInsightsByRange,
  getSalesByDay,
  getSalesForecast,
  getSalesMonth,
  getSalesToday,
  getTopProducts,
} from '../controllers/analytics.controller';
import { authMiddleware } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validate.middleware';

const router = Router();

const withLimitQuerySchema = z.object({
  body: z.object({}),
  params: z.object({}),
  query: z.object({
    limit: z.string().regex(/^\d+$/).optional(),
  }),
});

const noInputSchema = z.object({
  body: z.object({}),
  params: z.object({}),
  query: z.object({}),
});

const salesByDayQuerySchema = z.object({
  body: z.object({}),
  params: z.object({}),
  query: z.object({
    days: z.string().regex(/^\d+$/).optional(),
  }),
});

const salesInsightsByRangeSchema = z.object({
  body: z.object({}),
  params: z.object({}),
  query: z.object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
});

router.use(authMiddleware);

router.get('/top-products', validate(withLimitQuerySchema), getTopProducts);
router.get('/dashboard-rankings', validate(noInputSchema), getDashboardRankings);
router.get('/low-stock-count', validate(noInputSchema), getLowStockCount);
router.get('/sales-today', validate(noInputSchema), getSalesToday);
router.get('/sales-month', validate(noInputSchema), getSalesMonth);
router.get('/sales-by-day', validate(salesByDayQuerySchema), getSalesByDay);
router.get('/sales-insights-range', validate(salesInsightsByRangeSchema), getSalesInsightsByRange);
router.get('/profit-products', validate(withLimitQuerySchema), getProfitProducts);

router.get('/sales-forecast', validate(noInputSchema), getSalesForecast);
router.get('/price-recommendations', validate(noInputSchema), getPriceRecommendations);
router.get('/alerts', validate(noInputSchema), getBusinessAlerts);

export const analyticsRoutes = router;
