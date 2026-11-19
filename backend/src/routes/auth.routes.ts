import { Router } from 'express';
import { z } from 'zod';
import { getBootstrapStatus, login, registerInitialUser } from '../controllers/auth.controller';
import { validate } from '../middlewares/validate.middleware';

const router = Router();

const registerSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2),
    email: z.string().email(),
    password: z.string().min(6),
  }),
  params: z.object({}),
  query: z.object({}),
});

const loginSchema = z.object({
  body: z.object({
    email: z.string().email(),
    password: z.string().min(6),
  }),
  params: z.object({}),
  query: z.object({}),
});

router.get('/bootstrap-status', getBootstrapStatus);
router.post('/register', validate(registerSchema), registerInitialUser);
router.post('/login', validate(loginSchema), login);

export const authRoutes = router;
