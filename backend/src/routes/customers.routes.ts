import { Router } from 'express';
import { z } from 'zod';
import {
  createCustomer,
  deleteCustomer,
  getCustomer,
  listCustomers,
  updateCustomer,
} from '../controllers/customers.controller';
import { authMiddleware } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validate.middleware';

const router = Router();
const objectIdSchema = z.string().regex(/^[a-fA-F0-9]{24}$/);

const customerBodySchema = z.object({
  name: z.string().min(2),
  email: z.union([z.string().email(), z.literal('')]).optional(),
  phone: z.string().optional(),
  documentType: z.number().int().positive().optional(),
  documentNumber: z.string().optional(),
  conditionIvaReceptorId: z.number().int().positive().optional(),
  address: z.string().optional(),
  notes: z.string().optional(),
});

const listCustomersSchema = z.object({
  body: z.object({}),
  params: z.object({}),
  query: z.object({
    search: z.string().optional(),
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
  body: customerBodySchema.partial().refine((data) => Object.keys(data).length > 0, {
    message: 'Enviá al menos un campo para actualizar',
  }),
  params: z.object({
    id: objectIdSchema,
  }),
  query: z.object({}),
});

router.use(authMiddleware);

router.get('/', validate(listCustomersSchema), listCustomers);
router.get('/:id', validate(customerIdSchema), getCustomer);
router.post('/', validate(createCustomerSchema), createCustomer);
router.put('/:id', validate(updateCustomerSchema), updateCustomer);
router.delete('/:id', validate(customerIdSchema), deleteCustomer);

export const customersRoutes = router;
