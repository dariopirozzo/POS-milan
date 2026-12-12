import { Router } from 'express';
import { z } from 'zod';
import {
  allocateProductBarcode,
  createProduct,
  deleteProduct,
  getProducts,
  getProductCategories,
  previewProductPriceUpdate,
  applyProductPriceUpdate,
  createProductCategory,
  updateProductCategory,
  updateProduct,
} from '../controllers/products.controller';
import { authMiddleware } from '../middlewares/auth.middleware';
import { VAT_RATES } from '../models/Product';
import { validate } from '../middlewares/validate.middleware';

const router = Router();

const objectIdSchema = z.string().regex(/^[a-fA-F0-9]{24}$/);

const priceUpdatePercentage = z.number().finite().min(-100).refine((value) => value !== 0);
const uniqueIds = (ids: string[]) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length;
const priceUpdatePreviewSchema = z.object({
  body: z.object({
    percentage: priceUpdatePercentage,
    productIds: z.array(objectIdSchema).min(1).refine(uniqueIds),
  }),
  params: z.object({}),
  query: z.object({}),
});
const priceUpdateApplySchema = z.object({
  body: z.object({
    percentage: priceUpdatePercentage,
    products: z.array(z.object({
      productId: objectIdSchema,
      currentPrice: z.number().finite().min(0),
    })).min(1).refine((products) => uniqueIds(products.map(({ productId }) => productId))),
  }),
  params: z.object({}),
  query: z.object({}),
});

const listProductsSchema = z.object({
  body: z.object({}),
  params: z.object({}),
  query: z.object({
    page: z.string().regex(/^\d+$/).optional(),
    limit: z.string().regex(/^\d+$/).optional(),
    category: z.string().optional(),
    search: z.string().optional(),
    barcode: z.string().optional(),
    stock: z.enum(['in_stock', 'out_of_stock', 'low_stock']).optional(),
  }),
});

const vatTreatment = z.union([
  z.number().refine((rate) => VAT_RATES.some((allowed) => allowed === rate)),
  z.enum(['exempt', 'untaxed']),
]).nullable().optional();

const eanList = z.array(z.string().trim().min(1)).optional();

const createProductSchema = z.object({
  body: z.object({
    name: z.string().min(2),
    barcode: z.string().optional(),
    alternateBarcodes: eanList,
    category: z.string().optional(),
    supplier: z.string().optional(),
    supplierId: objectIdSchema.nullable().optional(),
    cost: z.number().min(0),
    price: z.number().min(0),
    profitPercentage: z.number().int().min(-100).optional(),
    stock: z.number().int().min(0),
    minimumStock: z.number().int().min(0),
    vatTreatment,
  }),
  params: z.object({}),
  query: z.object({}),
});

const updateProductSchema = z.object({
  body: z
    .object({
      name: z.string().min(2).optional(),
      barcode: z.string().optional(),
      alternateBarcodes: eanList,
      category: z.string().optional(),
      supplier: z.string().optional(),
      supplierId: objectIdSchema.nullable().optional(),
      cost: z.number().min(0).optional(),
      price: z.number().min(0).optional(),
      profitPercentage: z.number().int().min(-100).optional(),
      stock: z.number().int().optional(),
      minimumStock: z.number().int().min(0).optional(),
      vatTreatment,
    }).strict()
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

router.post('/generate-barcode', allocateProductBarcode);
router.post('/price-updates/preview', validate(priceUpdatePreviewSchema), previewProductPriceUpdate);
router.post('/price-updates/apply', validate(priceUpdateApplySchema), applyProductPriceUpdate);
router.get('/categories', getProductCategories);
router.post('/categories', validate(z.object({
  body: z.object({ name: z.string().trim().min(1).max(100) }),
  params: z.object({}),
  query: z.object({}),
})), createProductCategory);
router.put('/categories/:id', validate(z.object({
  body: z.object({
    name: z.string().trim().min(1).max(100).optional(),
    active: z.boolean().optional(),
  }).refine(data => Object.keys(data).length > 0),
  params: z.object({ id: objectIdSchema }),
  query: z.object({}),
})), updateProductCategory);
router.get('/', validate(listProductsSchema), getProducts);
router.post('/', validate(createProductSchema), createProduct);
router.put('/:id', validate(updateProductSchema), updateProduct);
router.delete('/:id', validate(productIdParamsSchema), deleteProduct);

export const productsRoutes = router;
