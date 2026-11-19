import { Router } from 'express';
import { z } from 'zod';
import { createPurchase } from '../controllers/purchases.controller';
import { authMiddleware } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validate.middleware';

const router = Router();

const createPurchaseSchema = z.object({
  body: z.object({
    supplier: z.string().min(2),
    items: z
      .array(
        z.object({
          productId: z.string().regex(/^[a-fA-F0-9]{24}$/),
          quantity: z.number().int().positive(),
          cost: z.number().min(0).optional(),
        })
      )
      .min(1),
  }),
  params: z.object({}),
  query: z.object({}),
});

router.use(authMiddleware);
router.post('/', validate(createPurchaseSchema), createPurchase);

export const purchasesRoutes = router;
