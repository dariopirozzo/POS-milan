import { Request } from 'express';

// Sellers can access the historical reprint action only through a customer account.
const employeeRoutes: Record<string, string[]> = {
  GET: ['/products', '/products/categories', '/suppliers', '/suppliers/:id/purchases',
    '/purchases', '/purchases/drafts', '/purchases/:id', '/customers', '/customers/operational-sales', '/customers/monthly-sales-print', '/customers/outstanding-sales', '/customers/:id',
    '/customers/:id/account', '/sales', '/sales/operational', '/sales/history', '/sales/:id', '/cash-register',
    '/purchase-orders', '/purchase-orders/:id', '/purchase-orders/:id/download'],
  POST: ['/auth/presence', '/auth/logout', '/suppliers', '/customers', '/products', '/products/generate-barcode',
    '/products/price-updates/preview', '/products/price-updates/apply', '/sales', '/sales/:id/reprint',
    '/sales/:id/retry-billing', '/sales/:id/issue-fiscal-ticket', '/customers/:id/account-receipts', '/customers/:id/account/:movementId/reprint',
    '/purchases', '/purchases/drafts/:id/complete', '/purchases/:id/payment-order',
    '/cash-register/open', '/cash-register/:id/close', '/purchase-orders', '/purchase-orders/:id/baseline'],
  PATCH: ['/purchase-orders/:id/quantities', '/purchase-orders/:id/header'],
  PUT: ['/products/:id', '/purchases/:id', '/purchases/drafts', '/purchases/drafts/:id'],
  DELETE: ['/purchases/drafts/:id'],
};

export function employeeMayAccess(req: Request) {
  const path = (req.baseUrl + req.path).replace(/\/$/, '').replace(/\/[a-f\d]{24}(?=\/|$)/gi, '/:id').replace(/(\/customers\/:id\/account)\/\d{1,10}(?=\/reprint$)/, '$1/:movementId');
  if (!employeeRoutes[req.method]?.includes(path) || req.query.source === 'dsi') return false;
  const editingProduct = req.method === 'PUT' && path === '/products/:id';
  if (path.startsWith('/products') && !editingProduct && req.body?.profitPercentage !== undefined) return false;
  if (path.startsWith('/purchases') && Array.isArray(req.body?.items) &&
      req.body.items.some((item: { profitPercentage?: unknown } | null) => item?.profitPercentage !== undefined)) return false;
  return true;
}
