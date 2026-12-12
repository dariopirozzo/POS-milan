import { employeeSettingsRoutes } from './employee-settings.routes';
import { Router } from 'express';
import { z } from 'zod';
import {
  changePassword,
  createAfipTestTicket,
  diagnoseArca,
  getSettings,
  updateBusiness,
  updateProfile,
} from '../controllers/settings.controller';
import { authMiddleware } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validate.middleware';

const router = Router();

const noInputSchema = z.object({
  body: z.object({}),
  params: z.object({}),
  query: z.object({}),
});

const updateProfileSchema = z.object({
  body: z
    .object({
      name: z.string().min(2).optional(),
      email: z.string().email().optional(),
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: 'Enviá al menos un campo para actualizar',
    }),
  params: z.object({}),
  query: z.object({}),
});

const changePasswordSchema = z.object({
  body: z.object({
    currentPassword: z.string().min(6),
    newPassword: z.string().min(6),
  }),
  params: z.object({}),
  query: z.object({}),
});

const businessUpdateSchema = z.object({
  body: z
    .object({
      taxRate: z.number().min(0).max(100).optional(),
      arcaCuil: z.string().regex(/^\d{2}-?\d{8}-?\d$/).optional(),
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: 'Enviá al menos un campo para actualizar',
    }),
  params: z.object({}),
  query: z.object({}),
});

router.use(authMiddleware);
router.use('/employees', employeeSettingsRoutes);
router.get('/', validate(noInputSchema), getSettings);
router.put('/profile', validate(updateProfileSchema), updateProfile);
router.put('/password', validate(changePasswordSchema), changePassword);
router.put('/business', validate(businessUpdateSchema), updateBusiness);
router.get('/business/arca/diagnostic', validate(noInputSchema), diagnoseArca);
router.post('/business/arca/test-ticket', validate(noInputSchema.extend({
  body: z.object({ reference: z.string().uuid() }),
})), createAfipTestTicket);

export const settingsRoutes = router;
