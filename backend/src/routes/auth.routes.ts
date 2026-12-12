import { Router } from 'express';
import { z } from 'zod';
import { getLoginStatus, login } from '../controllers/auth.controller';
import { validate } from '../middlewares/validate.middleware';

const router = Router();

const loginSchema = z.object({
  body: z.object({
    browserId: z.string().regex(/^[a-f0-9]{32}$/).optional(),
    identifier: z.string().trim().min(1).max(254).optional(),
    email: z.string().trim().email().optional(),
    password: z.string().min(6),
  }).refine(({ identifier, email }) => Boolean(identifier || email), 'Ingresá tu usuario o correo electrónico'),
  params: z.object({}),
  query: z.object({}),
});

router.get('/login-status', getLoginStatus);
router.post('/login', validate(loginSchema), login);

export const authRoutes = router;
