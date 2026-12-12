import { Router } from 'express';
import { z } from 'zod';
import {
  createSale,
  recordAccountReceipt,
  deleteSale,
  getSaleDetail,
  issueCreditNote,
  issueHistoricalCreditNote,
  issueFiscalTicket,
  listSales,
  listOperationalSales,
  listSalesHistory,
  getHistoricalSale,
  reprintSale,
  retrySaleBilling,
} from '../controllers/sales.controller';
import { authMiddleware } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validate.middleware';
import { INVOICE_LETTERS } from '../utils/fiscal-recipient';

const router = Router();
const objectIdSchema = z.string().regex(/^[a-fA-F0-9]{24}$/);
import { MAX_SALE_UNITS } from '../utils/sale-limits';

const paymentMethodSchema = z.enum(['cash', 'transfer', 'credit_card', 'debit_card', 'mixed', 'card', 'mercadopago']);
const receiptMethodSchema = z.enum(['cash', 'transfer', 'credit_card', 'debit_card']);
const invoiceTypeSchema = z.enum(['consumer_final', 'fiscal_ticket']);

const fiscalRecipientSchema = z.object({
  name: z.string().trim().max(250).optional(),
  address: z.string().trim().max(400).optional(),
  documentType: z.number().int().positive(),
  documentNumber: z.string().trim().min(1).max(30),
  conditionIvaReceptorId: z.number().int().positive(),
}).nullable().optional();

const createSaleBodySchema = z
  .object({
    clientReference: z.string().trim().min(1).max(120).optional(),
    invoiceType: invoiceTypeSchema.optional(),
    invoiceLetter: z.enum(INVOICE_LETTERS).optional(),
    fiscalRecipient: fiscalRecipientSchema,
    paymentMethod: paymentMethodSchema,
    customerId: objectIdSchema.optional(),
    initialPayment: z.number().finite().min(0).optional(),
    discountPercentage: z.number().min(0).max(100).optional(),
    paymentBreakdown: z
      .array(
        z.object({
          method: paymentMethodSchema.exclude(['mixed']),
          amount: z.number().min(0),
        }),
      )
      .optional(),
    printRequested: z.boolean().optional(),
    items: z
      .array(
        z.object({
          productId: objectIdSchema,
          quantity: z.number().int().positive(),
          price: z.number().min(0).optional(),
        }),
      )
      .min(1)
      .max(MAX_SALE_UNITS, `La venta no puede superar ${MAX_SALE_UNITS} productos en líneas de detalle`),
  })
  .superRefine((data, ctx) => {
    const totalUnits = data.items.reduce((sum, item) => sum + item.quantity, 0);

    if (totalUnits > MAX_SALE_UNITS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['items'],
        message: `La venta no puede superar ${MAX_SALE_UNITS} unidades en total`,
      });
    }
  });

const createSaleSchema = z.object({
  body: createSaleBodySchema,
  params: z.object({}),
  query: z.object({}),
});

const listSalesSchema = z.object({
  body: z.object({}),
  params: z.object({}),
  query: z.object({
    limit: z.string().regex(/^\d+$/).optional(),
  }),
});

const saleIdParamsSchema = z.object({
  body: z.object({}),
  params: z.object({
    id: objectIdSchema,
  }),
  query: z.object({}),
});

const retrySaleBillingSchema = z.object({
  body: z.unknown().optional(),
  params: z.object({
    id: objectIdSchema,
  }),
  query: z.object({}),
});

router.use(authMiddleware);
router.get('/', validate(listSalesSchema), listSales);
router.get('/operational', validate(z.object({ body: z.object({}), params: z.object({}), query: z.object({ page: z.string().regex(/^[1-9]\d{0,5}$/) }) })), listOperationalSales);
router.get('/history', validate(listSalesSchema.extend({
  query: z.object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    page: z.string().regex(/^[1-9]\d{0,6}$/).optional(),
  }),
})), listSalesHistory);
const historicalSaleParamsSchema = saleIdParamsSchema.extend({
  params: z.object({ id: z.string().regex(/^\d{1,10}$/) }),
});
const creditNoteBodySchema = z.object({ reason: z.string().trim().min(1).max(250) });

router.get('/history/:id', validate(historicalSaleParamsSchema), getHistoricalSale);
router.post('/history/:id/credit-note', validate(historicalSaleParamsSchema.extend({
  body: creditNoteBodySchema,
})), issueHistoricalCreditNote);
router.post('/:id/reprint', validate(saleIdParamsSchema), reprintSale);
router.get('/:id', validate(saleIdParamsSchema), getSaleDetail);
router.delete('/:id', validate(saleIdParamsSchema), deleteSale);
router.post('/:id/retry-billing', validate(retrySaleBillingSchema), retrySaleBilling);
router.post('/:id/credit-note', validate(saleIdParamsSchema.extend({
  body: creditNoteBodySchema,
})), issueCreditNote);
router.post('/:id/issue-fiscal-ticket', validate(retrySaleBillingSchema.extend({
  body: z.object({
    invoiceLetter: z.enum(INVOICE_LETTERS).optional(),
    fiscalRecipient: fiscalRecipientSchema,
  }).optional(),
})), issueFiscalTicket);
router.post('/:id/account-receipts', validate(saleIdParamsSchema.extend({
  body: z.object({
    reference: z.string().uuid(),
    method: receiptMethodSchema,
    amount: z.number().finite().min(0.01),
  }),
})), recordAccountReceipt);
router.post('/', validate(createSaleSchema), createSale);

export const salesRoutes = router;
