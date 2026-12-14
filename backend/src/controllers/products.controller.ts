import { Request, Response } from 'express';
import { createCategory, updateCategory } from '../services/categories.service';
import { Category } from '../models/Category';
import { productsService } from '../services/products.service';
import { generateProductBarcode } from '../services/product-barcodes.service';
import { asyncHandler } from '../utils/asyncHandler';
import { AppError } from '../utils/appError';

function assertUserBusiness(req: Request) {
  const businessId = req.user?.businessId;
  if (!businessId) throw new AppError('Unauthorized', 401);
  return businessId;
}

function operationalProduct(product: { toObject?: () => Record<string, unknown> } & object) {
  const data = { ...(product.toObject ? product.toObject() : product) } as Record<string, unknown>;
  const { _id, name, barcode, alternateBarcodes, category, supplier, supplierId, cost, price, profitPercentage, stock,
    minimumStock, vatTreatment, createdAt, updatedAt } = data;
  return { _id, name, barcode, alternateBarcodes, category, supplier, supplierId, cost, price, profitPercentage, stock,
    minimumStock, vatTreatment, createdAt, updatedAt };
}

export const getProducts = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);

  const result = await productsService.listProducts(businessId, {
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 10,
    category: req.query.category as string | undefined,
    search: req.query.search as string | undefined,
    barcode: req.query.barcode as string | undefined,
    stock: req.query.stock as 'in_stock' | 'out_of_stock' | 'low_stock' | undefined,
  });

  res.json(req.user?.role === 'employee' ? { ...result, items: result.items.map(operationalProduct) } : result);
});

export const createProduct = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const product = await productsService.createProduct(businessId, req.body);
  res.status(201).json(req.user?.role === 'employee' ? operationalProduct(product) : product);
});

export const allocateProductBarcode = asyncHandler(async (req: Request, res: Response) => {
  const barcode = await generateProductBarcode(assertUserBusiness(req));
  res.status(200).json({ barcode });
});

export const updateProduct = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const product = await productsService.updateProduct(businessId, req.params.id, req.body);
  res.status(200).json(req.user?.role === 'employee' ? operationalProduct(product) : product);
});

export const previewProductPriceUpdate = asyncHandler(async (req: Request, res: Response) => {
  const { productIds, percentage } = req.body;
  const preview = await productsService.previewPriceUpdate(assertUserBusiness(req), productIds, percentage);
  res.status(200).json(preview);
});

export const applyProductPriceUpdate = asyncHandler(async (req: Request, res: Response) => {
  const { products, percentage } = req.body;
  const result = await productsService.applyPriceUpdate(assertUserBusiness(req), products, percentage);
  res.status(200).json(result);
});

export const deleteProduct = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const result = await productsService.deleteProduct(businessId, req.params.id);
  res.status(200).json(result);
});

export const getProductCategories = asyncHandler(async (req: Request, res: Response) => {
  const categories = await Category.find({ businessId: assertUserBusiness(req) })
    .select('dsiId code name active').sort({ name: 1 });
  res.status(200).json(categories);
});

export const createProductCategory = asyncHandler(async (req: Request, res: Response) => {
  const category = await createCategory(assertUserBusiness(req), req.body.name);
  res.status(201).json(category);
});

export const updateProductCategory = asyncHandler(async (req: Request, res: Response) => {
  const category = await updateCategory(assertUserBusiness(req), req.params.id, req.body);
  res.status(200).json(category);
});
