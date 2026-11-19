import { Request, Response } from 'express';
import { productsService } from '../services/products.service';
import { asyncHandler } from '../utils/asyncHandler';
import { AppError } from '../utils/appError';

function assertUserBusiness(req: Request) {
  const businessId = req.user?.businessId;
  if (!businessId) throw new AppError('Unauthorized', 401);
  return businessId;
}

export const getProducts = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);

  const result = await productsService.listProducts(businessId, {
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 10,
    category: req.query.category as string | undefined,
    search: req.query.search as string | undefined,
  });

  res.status(200).json(result);
});

export const createProduct = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const product = await productsService.createProduct(businessId, req.body);
  res.status(201).json(product);
});

export const updateProduct = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const product = await productsService.updateProduct(businessId, req.params.id, req.body);
  res.status(200).json(product);
});

export const deleteProduct = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const result = await productsService.deleteProduct(businessId, req.params.id);
  res.status(200).json(result);
});
