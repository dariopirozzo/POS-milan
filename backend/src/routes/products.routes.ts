import { Router } from 'express';
import { z } from 'zod';
import {
  createProduct,
  deleteProduct,
  getProducts,
  updateProduct,
} from '../controllers/products.controller';
import { authMiddleware } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validate.middleware';

const router = Router();

const objectIdSchema = z.string().regex(/^[a-fA-F0-9]{24}$/);

const listProductsSchema = z.object({
  body: z.object({}),
  params: z.object({}),
  query: z.object({
    page: z.string().regex(/^\d+$/).optional(),
    limit: z.string().regex(/^\d+$/).optional(),
    category: z.string().optional(),
    search: z.string().optional(),
  }),
});

const createProductSchema = z.object({
  body: z.object({
    name: z.string().min(2),
    barcode: z.string().optional(),
    category: z.string().optional(),
    supplier: z.string().optional(),
    cost: z.number().min(0),
    price: z.number().min(0),
    stock: z.number().int().min(0),
    minimumStock: z.number().int().min(0),
  }),
  params: z.object({}),
  query: z.object({}),
});

const updateProductSchema = z.object({
  body: z
    .object({
      name: z.string().min(2).optional(),
      barcode: z.string().optional(),
      category: z.string().optional(),
      supplier: z.string().optional(),
      cost: z.number().min(0).optional(),
      price: z.number().min(0).optional(),
      stock: z.number().int().min(0).optional(),
      minimumStock: z.number().int().min(0).optional(),
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: 'Enviá al menos un campo para actualizar',
    }),
  params: z.object({
    id: objectIdSchema,
  }),
  query: z.object({}),
});

const productIdParamsSchema = z.object({
  body: z.object({}),
  params: z.object({
    id: objectIdSchema,
  }),
  query: z.object({}),
});

router.use(authMiddleware);

router.get('/', validate(listProductsSchema), getProducts);
router.post('/', validate(createProductSchema), createProduct);
router.put('/:id', validate(updateProductSchema), updateProduct);
router.delete('/:id', validate(productIdParamsSchema), deleteProduct);

export const productsRoutes = router;
