import { Request, Response } from 'express';
import { customersService } from '../services/customers.service';
import { asyncHandler } from '../utils/asyncHandler';
import { AppError } from '../utils/appError';

function assertUserBusiness(req: Request) {
  const businessId = req.user?.businessId;

  if (!businessId) throw new AppError('Unauthorized', 401);

  return businessId;
}

export const listCustomers = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const result = await customersService.listCustomers(businessId, {
    search: req.query.search as string | undefined,
  });

  res.status(200).json(result);
});

export const getCustomer = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const result = await customersService.getCustomer(businessId, req.params.id);

  res.status(200).json(result);
});

export const createCustomer = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const result = await customersService.createCustomer(businessId, req.body);

  res.status(201).json(result);
});

export const updateCustomer = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const result = await customersService.updateCustomer(businessId, req.params.id, req.body);

  res.status(200).json(result);
});

export const deleteCustomer = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  await customersService.deleteCustomer(businessId, req.params.id);

  res.status(204).send();
});
