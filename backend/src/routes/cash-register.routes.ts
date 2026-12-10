import { Router } from 'express';
import { z } from 'zod';
import {
  closeCashRegister,
  getCashRegisterClosureDetail,
  getCashRegisterMonthlySummary,
  getCashRegisterOverview,
  listCashRegisterHistory,
  getHistoricalCashRegisterShift,
  getCashRegisterSummaryByRange,
  listCashRegisterClosures,
  openCashRegister,
  registerSupplierPayment,
  updateSupplierPayment,
  deleteSupplierPayment,
  deleteCashRegisterClosure,
} from '../controllers/cash-register.controller';
import { authMiddleware } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validate.middleware';

const router = Router();
const objectIdSchema = z.string().regex(/^[a-fA-F0-9]{24}$/);

const noInputSchema = z.object({
  body: z.object({}),
  params: z.object({}),
  query: z.object({}),
});

const openCashSchema = z.object({
  body: z.object({
    openingCash: z.number().min(0).optional(),
    trigger: z.enum(['manual', 'automatic']).optional(),
  }),
  params: z.object({}),
  query: z.object({}),
});

const closeCashSchema = z.object({
  body: z.object({
    actualCash: z.number().min(0).optional(),
  }),
  params: z.object({ id: objectIdSchema }),
  query: z.object({}),
});

const supplierPaymentSchema = z.object({
  body: z.object({
    supplierName: z.string().trim().min(1).optional(),
    amount: z.number().positive(),
    paymentMethod: z.enum(['cash', 'transfer', 'credit_card', 'debit_card']),
    note: z.string().trim().max(300).optional(),
  }),
  params: z.object({ id: objectIdSchema }),
  query: z.object({}),
});

const supplierPaymentByIdSchema = z.object({
  body: z.object({}),
  params: z.object({
    id: objectIdSchema,
    paymentId: objectIdSchema,
  }),
  query: z.object({}),
});

const updateSupplierPaymentSchema = z.object({
  body: z.object({
    supplierName: z.string().trim().min(1).optional(),
    amount: z.number().positive(),
    paymentMethod: z.enum(['cash', 'transfer', 'credit_card', 'debit_card']),
    note: z.string().trim().max(300).optional(),
  }),
  params: z.object({
    id: objectIdSchema,
    paymentId: objectIdSchema,
  }),
  query: z.object({}),
});

const closureIdSchema = z.object({
  body: z.object({}),
  params: z.object({ id: objectIdSchema }),
  query: z.object({}),
});

const closuresListSchema = z.object({
  body: z.object({}),
  params: z.object({}),
  query: z.object({
    limit: z.string().regex(/^\d+$/).optional(),
  }),
});

const summaryRangeSchema = z.object({
  body: z.object({}),
  params: z.object({}),
  query: z.object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
});

const summaryMonthSchema = z.object({
  body: z.object({}),
  params: z.object({}),
  query: z.object({
    year: z.string().regex(/^\d{4}$/),
    month: z.string().regex(/^\d{1,2}$/),
  }),
});

router.use(authMiddleware);
router.get('/', validate(noInputSchema), getCashRegisterOverview);
router.get('/summary-range', validate(summaryRangeSchema), getCashRegisterSummaryByRange);
router.get('/summary-month', validate(summaryMonthSchema), getCashRegisterMonthlySummary);
router.post('/open', validate(openCashSchema), openCashRegister);
router.get('/closures', validate(closuresListSchema), listCashRegisterClosures);
router.get('/history', validate(summaryRangeSchema.extend({
  query: summaryRangeSchema.shape.query.extend({ page: z.string().regex(/^[1-9]\d{0,6}$/).optional() }),
})), listCashRegisterHistory);
router.get('/history/:id', validate(closureIdSchema.extend({
  params: z.object({ id: z.string().regex(/^\d{1,10}$/) }),
})), getHistoricalCashRegisterShift);
router.get('/closures/:id', validate(closureIdSchema), getCashRegisterClosureDetail);
router.delete('/closures/:id', validate(closureIdSchema), deleteCashRegisterClosure);
router.post('/:id/close', validate(closeCashSchema), closeCashRegister);
router.post('/:id/supplier-payments', validate(supplierPaymentSchema), registerSupplierPayment);
router.put(
  '/:id/supplier-payments/:paymentId',
  validate(updateSupplierPaymentSchema),
  updateSupplierPayment,
);
router.delete(
  '/:id/supplier-payments/:paymentId',
  validate(supplierPaymentByIdSchema),
  deleteSupplierPayment,
);

export const cashRegisterRoutes = router;
