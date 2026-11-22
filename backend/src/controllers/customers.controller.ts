import { Request, Response } from 'express';
import { customersService } from '../services/customers.service';
import { asyncHandler } from '../utils/asyncHandler';
import { Sale } from '../models/Sale';
import { roundAmount } from '../utils/sales';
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
    includeArchived: req.query.includeArchived === "true",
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
  const result = await customersService.createCustomer(businessId, req.body, req.user?.userId);

  res.status(201).json(result);
});

export const updateCustomer = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const result = await customersService.updateCustomer(businessId, req.params.id, req.body);

  res.status(200).json(result);
});

export const deleteCustomer = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  await customersService.deactivateCustomer(businessId, req.params.id);

  res.status(204).send();
});


export const getCustomerDsiHistory = asyncHandler(async (req: Request, res: Response) => {
  const result = await customersService.getDsiHistory(
    assertUserBusiness(req), req.params.id,
    req.query.series === 'recibos' ? 'recibos' : 'ventas',
    req.query.before === undefined ? undefined : Number(req.query.before),
  );
  res.json(result);
});


export const getCustomerAccount = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const rows = await Sale.find({
    businessId, customerId: req.params.id,
    $or: [{ status: 'completed' }, { status: { $exists: false } }],
  }).select('_id total initialPayment accountReceipts createdAt ticketNumber fiscalInvoice').sort({ createdAt: -1, _id: -1 }).lean();
  res.json(rows.map(row => {
    const receipts = row.accountReceipts ?? [];
    const paid = roundAmount(receipts.reduce((sum, receipt) => sum + receipt.amount, row.initialPayment ?? row.total));
    return {
      id: String(row._id), createdAt: row.createdAt, ticketNumber: row.ticketNumber, total: row.total, paid,
      balance: roundAmount(row.total - paid), initialPayment: row.initialPayment ?? row.total, receipts,
      voucherType: row.fiscalInvoice?.voucherType ?? null,
    };
  }));
});
