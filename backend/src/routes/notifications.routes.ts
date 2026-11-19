import { Router } from 'express';
import { z } from 'zod';
import {
  createDeveloperMessage,
  dismissNotification,
  getNotifications,
} from '../controllers/notifications.controller';
import { authMiddleware } from '../middlewares/auth.middleware';
import { developerKeyMiddleware } from '../middlewares/developer-key.middleware';
import { validate } from '../middlewares/validate.middleware';

const router = Router();

const objectIdSchema = z.string().regex(/^[a-fA-F0-9]{24}$/);

const notificationsQuerySchema = z.object({
  body: z.object({}),
  params: z.object({}),
  query: z.object({
    limit: z.coerce.number().int().min(1).max(20).default(5).optional(),
  }),
});

const developerMessageSchema = z.object({
  body: z
    .object({
      title: z.string().min(3),
      body: z.string().min(3),
      severity: z.enum(['info', 'warning', 'critical', 'success']).optional(),
      businessId: objectIdSchema.optional(),
      actionLabel: z.string().min(2).optional(),
      actionPath: z.string().min(1).optional(),
      startsAt: z.string().datetime().optional(),
      expiresAt: z.string().datetime().optional(),
      sentBy: z.string().min(2).optional(),
    })
    .refine(
      (data) => (data.actionLabel && data.actionPath) || (!data.actionLabel && !data.actionPath),
      {
        message: 'actionLabel y actionPath deben enviarse juntos',
      }
    ),
  params: z.object({}),
  query: z.object({}),
});

const dismissNotificationSchema = z.object({
  body: z.object({
    notificationId: z.string().min(3),
  }),
  params: z.object({}),
  query: z.object({}),
});

router.get('/', authMiddleware, validate(notificationsQuerySchema), getNotifications);
router.post('/dismiss', authMiddleware, validate(dismissNotificationSchema), dismissNotification);
router.post(
  '/developer-messages',
  developerKeyMiddleware,
  validate(developerMessageSchema),
  createDeveloperMessage
);

export const notificationsRoutes = router;
