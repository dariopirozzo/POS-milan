import { accountLinks } from '../services/dsi-account';
import { withHistoricalSaleLines } from '../services/historical-sale-lines';
import { Request, Response } from 'express';
import { Types } from 'mongoose';
import { customersService } from '../services/customers.service';
import { asyncHandler } from '../utils/asyncHandler';
import { Sale } from '../models/Sale';
import { SaleItem } from '../models/SaleItem';
import { Customer } from '../models/Customer';
import { roundAmount } from '../utils/sales';
import { AppError } from '../utils/appError';
import { Business } from '../models/Business';
import { salesHistoryService } from '../services/sales-history.service';
import { salesService } from '../services/sales.service';

function assertUserBusiness(req: Request) {
  const businessId = req.user?.businessId;

  if (!businessId) throw new AppError('Unauthorized', 401);

  return businessId;
}

function employeeCustomer(customer: Awaited<ReturnType<typeof customersService.getCustomer>>) {
  const { id, name, email, phone, documentType, documentNumber, conditionIvaReceptorId, address, inactive, outstandingBalance } = customer;
  return { id, name, email, phone, documentType, documentNumber, conditionIvaReceptorId, address, inactive, outstandingBalance };
}

export const listCustomers = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const result = await customersService.listCustomers(businessId, {
    search: req.query.search as string | undefined,
    includeArchived: req.query.includeArchived === "true",
  });

  res.json(req.user?.role === 'employee' ? result.map(employeeCustomer) : result);
});

export const getOutstandingSales = asyncHandler(async (req: Request, res: Response) => {
  const sales = await customersService.listOutstandingSales(assertUserBusiness(req));
  res.set('Cache-Control', 'no-store').json(sales);
});

const customerSaleOrigin = [
  { salesOrigin: 'customers' },
  { salesOrigin: { $exists: false }, salesPointCode: '012' },
  { salesOrigin: { $exists: false }, salesPointCode: { $exists: false }, customerId: { $type: 'objectId' } },
];

function currentCustomerMonth(businessId: string) {
  const now = new Date();
  const to = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
  const from = to.slice(0, 8) + '01';
  const filter = {
    businessId, status: 'completed', $or: customerSaleOrigin,
    createdAt: { $gte: new Date(`${from}T00:00:00-03:00`), $lte: now },
  };
  return { from, to, filter };
}

// The print action has a fixed period and a separate projection from the seller's on-screen list.
export const getMonthlySalesPrint = asyncHandler(async (req: Request, res: Response) => {
  const { from, to, filter } = currentCustomerMonth(assertUserBusiness(req));
  const rows = await Sale.find(filter)
    .select('createdAt ticketNumber salesPointCode customerSnapshot.name total paymentMethod initialPayment fiscalInvoice.pointOfSale fiscalInvoice.voucherNumber')
    .sort({ createdAt: 1, _id: 1 }).lean();
  res.set('Cache-Control', 'no-store').json({
    from, to,
    sales: rows.map(row => ({
      createdAt: row.createdAt,
      ticketNumber: row.ticketNumber ?? null,
      salesPoint: row.salesPointCode ?? '012',
      invoicePoint: row.fiscalInvoice?.pointOfSale ?? null,
      invoiceNumber: row.fiscalInvoice?.voucherNumber ?? null,
      name: row.customerSnapshot?.name ?? 'Cliente',
      total: row.total,
      method: row.initialPayment === 0 ? 'account' : row.paymentMethod,
    })),
  });
});

export const getCustomerOperationalSales = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const { from, to: today, filter } = currentCustomerMonth(businessId);
  const [monthly, pending] = await Promise.all([
    Sale.find(filter).select('source customerId customerSnapshot.name createdAt ticketNumber total initialPayment accountReceipts.amount invoiceType fiscalInvoice.voucherType fiscalInvoice.voucherNumber').sort({ createdAt: -1, _id: -1 }).lean(),
    Sale.find({
      businessId, source: { $ne: 'dsi' }, status: { $ne: 'cancelled' }, $or: customerSaleOrigin,
      billingStatus: 'pending', invoiceType: 'fiscal_ticket',
    }).select('customerId customerSnapshot.name createdAt status').sort({ createdAt: -1, _id: -1 }).lean(),
  ]);
  const legacyPayments = await customersService.getLegacyPayments(businessId, monthly);
  res.json({
    from, to: today,
    sales: monthly.map(sale => ({
      id: String(sale._id), customerId: String(sale.customerId), customerName: sale.customerSnapshot?.name ?? 'Cliente',
      createdAt: sale.createdAt, ticketNumber: sale.ticketNumber ?? null,
      balance: roundAmount(sale.total - (legacyPayments.get(String(sale._id)) ?? (sale.accountReceipts ?? []).reduce((sum, receipt) => sum + receipt.amount, sale.initialPayment ?? sale.total))),
      invoiceType: sale.invoiceType ?? 'consumer_final', voucherType: sale.fiscalInvoice?.voucherType ?? null,
      voucherNumber: sale.fiscalInvoice?.voucherNumber ?? null,
    })),
    pending: pending.map(sale => ({
      id: String(sale._id), createdAt: sale.createdAt, status: sale.status,
      customer: { id: String(sale.customerId), name: sale.customerSnapshot?.name ?? 'Cliente' },
    })),
  });
});

export const getCustomerSalesCommission = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const fromDate = String(req.query.from ?? today.slice(0, 8) + '01');
  const toDate = String(req.query.to ?? today);
  const [result] = await Sale.aggregate([
    {
      $match: {
        businessId: new Types.ObjectId(businessId),
        status: 'completed',
        $or: customerSaleOrigin,
        createdAt: {
          $gte: new Date(`${fromDate}T00:00:00-03:00`),
          $lte: new Date(`${toDate}T23:59:59.999-03:00`),
        },
      },
    },
    {
      $lookup: {
        from: 'saleitems',
        localField: '_id',
        foreignField: 'saleId',
        as: 'items',
      },
    },
    {
      $group: {
        _id: null,
        salesCount: { $sum: 1 },
        salesTotal: { $sum: '$total' },
        units: { $sum: { $sum: '$items.quantity' } },
      },
    },
  ]);
  const saleRows = await Sale.find({
    businessId,
    status: 'completed',
    $or: customerSaleOrigin,
    createdAt: {
      $gte: new Date(`${fromDate}T00:00:00-03:00`),
      $lte: new Date(`${toDate}T23:59:59.999-03:00`),
    },
  }).select(
    '_id source customerId customerSnapshot total initialPayment accountReceipts createdAt ticketNumber invoiceType billingStatus fiscalInvoice',
  ).sort({ createdAt: -1, _id: -1 }).lean();
  const legacyPayments = await customersService.getLegacyPayments(businessId, saleRows);
  const sales = saleRows.map(sale => {
    const receipts = sale.accountReceipts ?? [];
    const paid = legacyPayments.get(String(sale._id)) ?? roundAmount(receipts.reduce((sum, receipt) => sum + receipt.amount, sale.initialPayment ?? sale.total));
    return {
      id: String(sale._id),
      customerId: String(sale.customerId),
      customerName: sale.customerSnapshot?.name ?? 'Cliente',
      createdAt: sale.createdAt,
      ticketNumber: sale.ticketNumber ?? null,
      total: sale.total,
      paid,
      balance: roundAmount(sale.total - paid),
      billingStatus: sale.billingStatus ?? 'not_applicable',
      invoiceType: sale.invoiceType ?? 'consumer_final',
      voucherType: sale.fiscalInvoice?.voucherType ?? null,
      voucherNumber: sale.fiscalInvoice?.voucherNumber ?? null,
    };
  });
  const salesTotal = roundAmount(Number(result?.salesTotal ?? 0));
  res.json({
    percentage: 2,
    salesTotal,
    commission: roundAmount(salesTotal * 0.02),
    salesCount: Number(result?.salesCount ?? 0),
    units: Number(result?.units ?? 0),
    from: fromDate,
    to: toDate,
    sales,
  });
});

export const getCustomer = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const result = await customersService.getCustomer(businessId, req.params.id);

  res.json(req.user?.role === 'employee' ? employeeCustomer(result) : result);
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
    businessId, customerId: req.params.id, source: { $ne: 'dsi' },
    $or: [{ status: 'completed' }, { status: { $exists: false } }],
  }).select('_id total initialPayment accountReceipts createdAt ticketNumber invoiceType billingStatus fiscalInvoice').sort({ createdAt: -1, _id: -1 }).lean();
  const nativeItems = rows.map(row => {
    const receipts = row.accountReceipts ?? [];
    const paid = roundAmount(receipts.reduce((sum, receipt) => sum + receipt.amount, row.initialPayment ?? row.total));
    return {
      id: String(row._id),
      source: 'milan',
      sourceId: String(row._id),
      sortDate: row.createdAt,
      createdAt: row.createdAt,
      ticketNumber: row.ticketNumber ?? null,
      displayNumber: row.ticketNumber ? String(row.ticketNumber) : String(row._id).slice(-6),
      total: row.total,
      paid,
      balance: roundAmount(row.total - paid),
      initialPayment: row.initialPayment ?? row.total,
      receipts,
      invoiceType: row.invoiceType ?? 'consumer_final',
      billingStatus: row.billingStatus ?? 'not_applicable',
      voucherType: row.fiscalInvoice?.voucherType ?? null,
      voucherNumber: row.fiscalInvoice?.voucherNumber ?? null,
      documentLabel: null,
    };
  });

  const customer = await Customer.findOne({ _id: req.params.id, businessId }).select('dsiId').lean();
  const dsiSales = customer?.dsiId
    ? await Sale.db.db!.collection('sales').find({
        businessId: new Types.ObjectId(businessId),
        source: 'dsi',
        IdEntidad: customer.dsiId,
        Tipo: 'F',
        FechaBaja: null,
      }).sort({ Fecha: -1, IdMovimiento: -1 }).toArray()
    : [];
  const allDsiLinks = dsiSales.flatMap(record => record.imputaciones ?? []) as Array<{
    Tipo: string;
    IdImputacion: number;
  }>;
  const [activeDsiReceipts, activeDsiCredits] = customer?.dsiId && dsiSales.length
    ? await Promise.all([
        Sale.db.db!.collection('receipts').find(
          {
            businessId: new Types.ObjectId(businessId),
            source: 'dsi',
            IdEntidad: customer.dsiId,
            IdMovimiento: { $in: allDsiLinks.filter(link => link.Tipo === 'P').map(link => link.IdImputacion) },
            FechaBaja: null,
          },
          { projection: { IdMovimiento: 1, Fecha: 1 } },
        ).toArray(),
        Sale.db.db!.collection('sales').find(
          {
            businessId: new Types.ObjectId(businessId),
            source: 'dsi',
            IdEntidad: customer.dsiId,
            IdMovimiento: { $in: allDsiLinks.filter(link => link.Tipo === 'C').map(link => link.IdImputacion) },
            Tipo: 'C',
            FechaBaja: null,
          },
          { projection: { IdMovimiento: 1, Fecha: 1 } },
        ).toArray(),
      ])
    : [[], []];
  const activeReceiptSet = new Map(activeDsiReceipts.map(record => [Number(record.IdMovimiento), record.Fecha]));
  const activeCreditSet = new Map(activeDsiCredits.map(record => [Number(record.IdMovimiento), record.Fecha]));
  const historicalItems = dsiSales.map(record => {
    const historicalLinks = accountLinks(record)
      .filter(link => link.Tipo === 'P' ? activeReceiptSet.has(link.IdImputacion) : link.Tipo === 'C' && activeCreditSet.has(link.IdImputacion));
    const historicalReceipts = historicalLinks.map(link => ({
      reference: `dsi-${link.Tipo}-${link.IdImputacion}`,
      method: 'legacy',
      label: `${link.Tipo === 'C' ? 'Crédito' : 'Recibo'} DSI #${link.IdImputacion}`,
      amount: Number(link.Importe),
      createdAt: `${link.Tipo === 'P' ? activeReceiptSet.get(link.IdImputacion) : activeCreditSet.get(link.IdImputacion)}T12:00:00-03:00`,
    }));
    const milanReceipts = (record.milanAccountReceipts ?? []) as Array<Record<string, unknown>>;
    const historicalPaid = historicalLinks.reduce((sum, link) => sum + Number(link.Importe ?? 0), 0);
    const newPaid = milanReceipts.reduce((sum, receipt) => sum + Number(receipt.amount ?? 0), 0);
    const paid = roundAmount(historicalPaid + newPaid);
    return {
      id: `dsi-${record.IdMovimiento}`,
      source: 'dsi',
      sourceId: String(record.IdMovimiento),
      correctedReceiptId: record.milanReceiptCorrection?.receiptId,
      sortDate: record.Fecha,
      createdAt: `${record.Fecha}T12:00:00-03:00`,
      ticketNumber: null,
      displayNumber: String(record.Numero ?? record.IdMovimiento),
      total: Number(record.ImpTotal),
      paid,
      balance: roundAmount(Number(record.ImpTotal) - paid),
      initialPayment: 0,
      receipts: [...historicalReceipts, ...milanReceipts.map(receipt => ({ ...receipt, method: String(receipt.method) }))],
      invoiceType: 'fiscal_ticket',
      billingStatus: 'billed',
      voucherType: null,
      voucherNumber: null,
      documentLabel: String(record.comprobante ?? 'Comprobante DSI'),
    };
  });

  const saleIds = [...rows.map(row => row._id)];
  const detailRows = saleIds.length
    ? await SaleItem.find({ saleId: { $in: saleIds } })
      .select('saleId productName quantity price')
      .sort({ createdAt: 1 })
      .lean()
    : [];
  const itemsBySale = new Map<string, Array<{ name: string; quantity: number; price: number; total: number }>>();
  for (const item of detailRows) {
    const saleId = String(item.saleId);
    const items = itemsBySale.get(saleId) ?? [];
    items.push({
      name: item.productName ?? 'Producto',
      quantity: item.quantity,
      price: item.price,
      total: roundAmount(item.quantity * item.price),
    });
    itemsBySale.set(saleId, items);
  }
  const dsiItems = new Map<string, Array<{ name: string; quantity: number; price: number; total: number }>>();
  for (const record of await withHistoricalSaleLines(dsiSales)) {
    dsiItems.set(String(record.IdMovimiento), ((record.detalle ?? []) as Array<Record<string, unknown>>).map(line => ({
      name: String(line.Descripcion ?? line.CodArticulo ?? 'Producto'),
      quantity: Number(line.Cantidad ?? 0),
      price: Number(line.ImpUnitario ?? 0),
      total: roundAmount(Number(line.Cantidad ?? 0) * Number(line.ImpUnitario ?? 0)),
    })));
  }
  const accountRows = [
    ...nativeItems.map(item => ({ ...item, items: itemsBySale.get(item.sourceId) ?? [] })),
    ...historicalItems.map(item => ({ ...item, items: dsiItems.get(item.sourceId) ?? [] })),
  ].sort((a, b) => new Date(String(b.sortDate)).getTime() - new Date(String(a.sortDate)).getTime());
  if (req.user?.role === 'employee') {
    res.json(accountRows.map(row => ({
      id: row.id, source: row.source, sourceId: row.sourceId, displayNumber: row.displayNumber,
      createdAt: row.createdAt, balance: row.balance, hasPayments: Number(row.paid) > 0,
      invoiceType: row.invoiceType, billingStatus: row.billingStatus, documentLabel: row.documentLabel,
      voucherType: row.voucherType, voucherNumber: row.voucherNumber,
      items: row.items.map(({ name, quantity }) => ({ name, quantity })),
    })));
    return;
  }
  res.json(accountRows.map(({ sortDate: _sortDate, ...item }) => item));
});

export const reprintCustomerHistoricalSale = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const customer = await Customer.findOne({ _id: req.params.id, businessId }).select('dsiId').lean();
  const movementId = Number(req.params.movementId);
  if (customer?.dsiId == null) throw new AppError('Comprobante no encontrado', 404);

  const [sale, business] = await Promise.all([
    salesHistoryService.getLegacy(businessId, movementId, customer.dsiId),
    Business.findById(businessId).select('name address arcaCuil').lean(),
  ]);
  const { id, status, createdAt, total, itemCount, historical: document, fiscalReference, items, customer: recipient } = sale;
  res.set('Cache-Control', 'no-store').json({
    sale: { id, status, createdAt, total, itemCount, historical: document, fiscalReference, items, customer: recipient },
    business: business && { name: business.name, address: business.address, arcaCuil: business.arcaCuil },
  });
});

export const recordCustomerAccountReceipt = asyncHandler(async (req: Request, res: Response) => {
  const businessId = assertUserBusiness(req);
  const userId = req.user?.userId;
  if (!userId) throw new AppError('Unauthorized', 401);
  if (req.body.source === 'dsi') {
    await customersService.recordDsiAccountReceipt(businessId, req.params.id, userId, {
      movementId: Number(req.body.sourceId),
      reference: req.body.reference,
      method: req.body.method,
      amount: req.body.amount,
    });
  } else {
    if (!Types.ObjectId.isValid(req.body.sourceId) || !await Sale.exists({
      _id: req.body.sourceId, businessId, customerId: req.params.id, source: { $ne: 'dsi' },
    })) throw new AppError('No se encontró la venta del cliente', 404);
    await salesService.recordAccountReceipt(businessId, userId, req.body.sourceId, req.body);
  }
  res.status(204).send();
});
