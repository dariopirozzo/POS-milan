import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSaleTicketHtml } from '../src/utils/receipt';
import type { SaleTicketPayload } from '../src/utils/receipt';

const basePayload: SaleTicketPayload = {
  type: 'sale_ticket',
  saleId: 'sale-1',
  businessId: 'business-1',
  businessName: 'Milan',
  businessAddress: 'Av. Principal 123',
  businessCuil: null,
  taxRate: 21,
  ticketNumber: 12,
  createdAt: '2026-11-26T20:00:00.000Z',
  invoiceType: 'consumer_final',
  paymentMethod: 'cash',
  paymentBreakdown: [{ method: 'cash', amount: 3500 }],
  initialPayment: 3500,
  cashRegisterSessionId: 'session-1',
  customer: {
    id: 'customer-1',
    name: 'Cliente de prueba',
  },
  items: [{
    productId: 'product-1',
    description: 'Producto',
    quantity: 1,
    unitPrice: 10000,
    lineTotal: 10000,
  }],
  subtotal: 10000,
  discountPercentage: 0,
  discountAmount: 0,
  total: 10000,
  billingStatus: 'not_applicable',
  billingError: null,
  fiscalInvoice: null,
};

test('el comprobante de venta a cuenta muestra el saldo pendiente', () => {
  const html = buildSaleTicketHtml(basePayload);

  assert.match(html, /RECIBIMOS/);
  assert.match(html, /3\.500,00/);
  assert.match(html, /SALDO PENDIENTE/);
  assert.match(html, /6\.500,00/);
});

test('una venta sin saldo conserva el comprobante habitual', () => {
  const html = buildSaleTicketHtml({
    ...basePayload,
    initialPayment: undefined,
    paymentBreakdown: [{ method: 'cash', amount: 10000 }],
  });

  assert.doesNotMatch(html, /SALDO PENDIENTE/);
});
