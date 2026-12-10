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
import { salesService } from '../services/sales.service';

type AccountRow = Record<string, unknown> & {
  sourceId: string;
  sortDate: Date | string;
};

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
        $or: [
          { salesOrigin: 'customers' },
          { salesOrigin: { $exists: false }, salesPointCode: '012' },
          { salesOrigin: { $exists: false }, salesPointCode: { $exists: false }, customerId: { $type: 'objectId' } },
        ],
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
    $or: [
      { salesOrigin: 'customers' },
      { salesOrigin: { $exists: false }, salesPointCode: '012' },
      { salesOrigin: { $exists: false }, salesPointCode: { $exists: false }, customerId: { $type: 'objectId' } },
    ],
    createdAt: {
      $gte: new Date(`${fromDate}T00:00:00-03:00`),
      $lte: new Date(`${toDate}T23:59:59.999-03:00`),
    },
  }).select(
    '_id customerId customerSnapshot total initialPayment accountReceipts createdAt ticketNumber invoiceType billingStatus fiscalInvoice',
  ).sort({ createdAt: -1, _id: -1 }).lean();
  const sales = saleRows.map(sale => {
    const receipts = sale.accountReceipts ?? [];
    const paid = roundAmount(receipts.reduce((sum, receipt) => sum + receipt.amount, sale.initialPayment ?? sale.total));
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
  }).select('_id total initialPayment accountReceipts createdAt ticketNumber invoiceType billingStatus fiscalInvoice').sort({ createdAt: -1, _id: -1 }).lean();
  const nativeItems: AccountRow[] = rows.map(row => {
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
  const historicalItems: AccountRow[] = dsiSales.map(record => {
    const historicalLinks = ((record.imputaciones ?? []) as Array<{ Tipo: string; IdImputacion: number; Importe: number }>)
      .filter(link => link.Tipo === 'P' ? activeReceiptSet.has(link.IdImputacion) : activeCreditSet.has(link.IdImputacion));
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
  res.json(accountRows.map(({ sortDate: _sortDate, ...item }) => item));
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
    await salesService.recordAccountReceipt(businessId, userId, req.body.sourceId, req.body);
  }
  res.status(204).send();
});
