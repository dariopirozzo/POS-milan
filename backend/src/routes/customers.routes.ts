import { Router } from 'express';
import { z } from 'zod';
import { profileTextFields } from '../utils/customer-profile';
import {
  createCustomer,
  deleteCustomer,
  getCustomer,
  getCustomerDsiHistory,
  getCustomerAccount,
  getCustomerSalesCommission,
  getCustomerOperationalSales,
  getMonthlySalesPrint,
  getOutstandingSales,
  reprintCustomerHistoricalSale,
  recordCustomerAccountReceipt,
  listCustomers,
  updateCustomer,
} from '../controllers/customers.controller';
import { authMiddleware } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validate.middleware';

const router = Router();
const objectIdSchema = z.string().regex(/^[a-fA-F0-9]{24}$/);

const customerProfileSchema = z.object({
  ...Object.fromEntries(profileTextFields.map(key => [key, z.string().trim().max(200).optional()])),
  birthDate: z.union([z.string().date(), z.literal('')]).optional(),
  creditAmount: z.number().finite().min(0).nullable().optional(),
  discountPercentage: z.number().min(0).max(100).nullable().optional(),
  billingPercentage: z.number().min(0).max(100).nullable().optional(),
});

const customerBodySchema = z.object({
  name: z.string().min(2),
  email: z.union([z.string().email(), z.literal('')]).optional(),
  phone: z.string().optional(),
  documentType: z.number().int().positive().optional(),
  documentNumber: z.string().optional(),
  conditionIvaReceptorId: z.number().int().positive().optional(),
  address: z.string().optional(),
  notes: z.string().optional(),
  profile: customerProfileSchema.optional(),
});

const listCustomersSchema = z.object({
  body: z.object({}),
  params: z.object({}),
  query: z.object({
    search: z.string().optional(),
    includeArchived: z.enum(["true", "false"]).optional(),
  }),
});

const customerIdSchema = z.object({
  body: z.object({}),
  params: z.object({
    id: objectIdSchema,
  }),
  query: z.object({}),
});

const createCustomerSchema = z.object({
  body: customerBodySchema,
  params: z.object({}),
  query: z.object({}),
});

const updateCustomerSchema = z.object({
  body: customerBodySchema.partial().extend({ inactive: z.boolean().optional() }).refine((data) => Object.keys(data).length > 0, {
    message: 'Enviá al menos un campo para actualizar',
  }),
  params: z.object({
    id: objectIdSchema,
  }),
  query: z.object({}),
});

router.use(authMiddleware);

router.get('/', validate(listCustomersSchema), listCustomers);
router.get('/outstanding-sales', getOutstandingSales);
router.get('/monthly-sales-print', getMonthlySalesPrint);
router.get('/operational-sales', getCustomerOperationalSales);
router.get('/commission', validate(z.object({
  body: z.object({}),
  params: z.object({}),
  query: z.object({
    from: z.string().date().optional(),
    to: z.string().date().optional(),
  }).refine(query => !query.from || !query.to || query.from <= query.to, {
    message: 'La fecha inicial debe ser anterior o igual a la final',
  }),
})), getCustomerSalesCommission);
router.get('/:id/dsi', validate(customerIdSchema.extend({
  query: z.object({
    series: z.enum(['ventas', 'recibos']).optional(),
    before: z.string().regex(/^\d{1,10}$/).optional(),
  }),
})), getCustomerDsiHistory);
router.get('/:id/account', validate(customerIdSchema), getCustomerAccount);
router.post('/:id/account/:movementId/reprint', validate(customerIdSchema.extend({
  params: z.object({ id: objectIdSchema, movementId: z.string().regex(/^\d{1,10}$/) }),
})), reprintCustomerHistoricalSale);
router.post('/:id/account-receipts', validate(customerIdSchema.extend({
  body: z.object({
    source: z.enum(['milan', 'dsi']),
    sourceId: z.string().min(1).max(30),
    reference: z.string().uuid(),
    method: z.enum(['cash', 'transfer', 'credit_card', 'debit_card']),
    amount: z.number().finite().min(0.01),
  }),
})), recordCustomerAccountReceipt);
router.get('/:id', validate(customerIdSchema), getCustomer);
router.post('/', validate(createCustomerSchema), createCustomer);
router.put('/:id', validate(updateCustomerSchema), updateCustomer);
router.delete('/:id', validate(customerIdSchema.extend({
  body: z.object({}).optional(),
})), deleteCustomer);

export const customersRoutes = router;
