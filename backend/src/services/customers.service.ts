import { accountLinks } from './dsi-account';
import { withHistoricalSaleLines } from './historical-sale-lines';
import mongoose, { Types } from 'mongoose';
import { Customer, activeCustomerFilter, type ICustomer } from '../models/Customer';
import { User } from '../models/User';
import { legacyCustomerProfile, type CustomerProfile } from '../utils/customer-profile';
import { Sale } from '../models/Sale';
import { roundAmount } from '../utils/sales';
import { AppError } from '../utils/appError';
import { CashRegisterSession } from '../models/CashRegisterSession';
import { mergePaymentTotals, type SinglePaymentMethod } from '../utils/sales';

type CustomerInput = {
  name?: string;
  email?: string;
  phone?: string;
  documentType?: number;
  documentNumber?: string;
  conditionIvaReceptorId?: number;
  address?: string;
  notes?: string;
  profile?: CustomerProfile;
};

function cleanString(value?: string | null) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function mapCustomer(
  customer: ICustomer,
  summary?: {
    purchasesCount?: number;
    invoiceACount?: number;
    totalSpent?: number;
    outstandingBalance?: number;
    lastPurchaseAt?: Date | null;
  },
  source?: Record<string, unknown>,
) {
  return {
    id: String(customer._id),
    name: customer.name,
    email: customer.email ?? '',
    phone: customer.phone ?? '',
    documentType: customer.documentType ?? null,
    documentNumber: customer.documentNumber ?? '',
    conditionIvaReceptorId: customer.conditionIvaReceptorId ?? 5,
    address: customer.address ?? '',
    notes: customer.notes ?? '',
    profile: { ...legacyCustomerProfile(source), ...customer.toObject().profile },
    createdByName: customer.createdByName ?? (typeof source?.UserAlta === 'string' ? source.UserAlta : null),
    dsiId: customer.dsiId ?? null,
    dsiArchivedAt: customer.dsiArchivedAt ?? null,
    inactive: customer.inactive ?? Boolean(customer.dsiArchivedAt || customer.deletedAt),
    purchasesCount: Number(summary?.purchasesCount ?? 0),
    invoiceACount: Number(summary?.invoiceACount ?? 0),
    totalSpent: Number(summary?.totalSpent ?? 0),
    outstandingBalance: Number(summary?.outstandingBalance ?? 0),
    lastPurchaseAt: summary?.lastPurchaseAt ?? null,
    createdAt: customer.createdAt,
    updatedAt: customer.updatedAt,
  };
}

function buildCustomerPayload(input: CustomerInput, options?: { includeDefaults?: boolean }) {
  return {
    name: cleanString(input.name),
    email: cleanString(input.email),
    phone: cleanString(input.phone),
    documentType: input.documentType,
    documentNumber: cleanString(input.documentNumber),
    conditionIvaReceptorId: input.conditionIvaReceptorId ?? (options?.includeDefaults ? 5 : undefined),
    address: cleanString(input.address),
    notes: cleanString(input.notes),
  };
}

async function getSourceProfiles(businessId: string, customers: ICustomer[]) {
  const ids = customers.flatMap(customer => customer.dsiId == null ? [] : [customer.dsiId]);
  if (!ids.length) return new Map<number, Record<string, unknown>>();
  const docs = await Customer.find({ businessId: new Types.ObjectId(businessId), dsiId: { $in: ids } })
    .select('dsiId legacyDsi').lean();
  return new Map(docs.map(doc => [Number(doc.dsiId), (doc.legacyDsi ?? {}) as Record<string, unknown>]));
}

async function getLegacyAccountSales(businessId: string, scope: { customerIds: number[] } | { saleIds: Types.ObjectId[] }) {
  const filter = 'saleIds' in scope
    ? { _id: { $in: scope.saleIds } }
    : { IdEntidad: { $in: scope.customerIds } };
  const owner = new Types.ObjectId(businessId);
  const db = Customer.db.db!;
  const sales = await db.collection('sales').find({
    businessId: owner,
    source: 'dsi',
    ...filter,
    Tipo: 'F',
    FechaBaja: null,
  }, { projection: {
    IdEntidad: 1, IdMovimiento: 1, Fecha: 1, Numero: 1, ImpTotal: 1, imputaciones: 1, milanReceiptCorrection: 1, 'milanAccountReceipts.amount': 1,
  } }).toArray();
  if (!sales.length) return [];
  const customerIds = [...new Set(sales.map(sale => Number(sale.IdEntidad)))];
  const links = sales.flatMap(record => record.imputaciones ?? []) as Array<{ Tipo: string; IdImputacion: number }>;
  const receiptIds = links.filter(link => link.Tipo === 'P').map(link => link.IdImputacion);
  const creditIds = links.filter(link => link.Tipo === 'C').map(link => link.IdImputacion);
  const [activeReceipts, activeCredits] = await Promise.all([
    db.collection('receipts').find({
      businessId: owner,
      source: 'dsi',
      IdEntidad: { $in: customerIds },
      IdMovimiento: { $in: receiptIds },
      FechaBaja: null,
    }, { projection: { IdEntidad: 1, IdMovimiento: 1 } }).toArray(),
    db.collection('sales').find({
      businessId: owner,
      source: 'dsi',
      IdEntidad: { $in: customerIds },
      IdMovimiento: { $in: creditIds },
      Tipo: 'C',
      FechaBaja: null,
    }, { projection: { IdEntidad: 1, IdMovimiento: 1 } }).toArray(),
  ]);
  const receiptSet = new Set(activeReceipts.map(row => String(row.IdEntidad) + ':' + row.IdMovimiento));
  const creditSet = new Set(activeCredits.map(row => String(row.IdEntidad) + ':' + row.IdMovimiento));
  return sales.map(sale => {
    const validPaid = accountLinks(sale)
      .filter(link => {
        const key = String(sale.IdEntidad) + ':' + link.IdImputacion;
        return link.Tipo === 'P' ? receiptSet.has(key) : link.Tipo === 'C' && creditSet.has(key);
      })
      .reduce((sum, link) => sum + Number(link.Importe ?? 0), 0);
    const newPaid = ((sale.milanAccountReceipts ?? []) as Array<{ amount: number }>)
      .reduce((sum, receipt) => sum + Number(receipt.amount ?? 0), 0);
    const saleDate = sale.Fecha
      ? new Date(String(sale.Fecha).length === 10 ? `${sale.Fecha}T12:00:00-03:00` : String(sale.Fecha))
      : null;
    const total = Number(sale.ImpTotal ?? 0);
    const paid = roundAmount(validPaid + newPaid);
    return {
      saleId: String(sale._id), customerId: Number(sale.IdEntidad), id: 'dsi-' + sale.IdMovimiento,
      displayNumber: String(sale.Numero ?? sale.IdMovimiento), saleDate, total, paid,
      balance: roundAmount(total - paid),
    };
  });
}

async function getLegacyAccountSummaries(businessId: string, customerIds: number[]) {
  const sales = await getLegacyAccountSales(businessId, { customerIds });
  const summaries = new Map<number, {
    purchasesCount: number;
    totalSpent: number;
    outstandingBalance: number;
    lastPurchaseAt: Date | null;
  }>();
  for (const sale of sales) {
    const { customerId, saleDate } = sale;
    const summary = summaries.get(customerId) ?? {
      purchasesCount: 0,
      totalSpent: 0,
      outstandingBalance: 0,
      lastPurchaseAt: null,
    };
    summary.purchasesCount += 1;
    summary.totalSpent += sale.total;
    summary.outstandingBalance += Math.max(0, sale.balance);
    if (saleDate && (!summary.lastPurchaseAt || saleDate > summary.lastPurchaseAt)) {
      summary.lastPurchaseAt = saleDate;
    }
    summaries.set(customerId, summary);
  }
  return summaries;
}

export class CustomersService {
  async getLegacyPayments(businessId: string, rows: { _id: Types.ObjectId; source?: string }[]) {
    const ids = rows.filter(row => row.source === 'dsi').map(row => row._id);
    if (!ids.length) return new Map<string, number>();
    const sales = await getLegacyAccountSales(businessId, { saleIds: ids });
    return new Map(sales.map(sale => [sale.saleId, sale.paid]));
  }

  async listOutstandingSales(businessId: string) {
    const customers = await Customer.find({ businessId }).select('name dsiId').lean();
    const names = new Map(customers.map(customer => [String(customer._id), customer.name]));
    const legacyCustomers = new Map(customers.flatMap(customer =>
      customer.dsiId == null ? [] : [[customer.dsiId, String(customer._id)] as const],
    ));
    const [native, legacy] = await Promise.all([
      Sale.find({
        businessId, customerId: { $in: customers.map(customer => customer._id) },
        initialPayment: { $type: 'number' },
        source: { $ne: 'dsi' },
        $or: [{ status: 'completed' }, { status: { $exists: false } }],
      }).select('customerId ticketNumber createdAt total initialPayment accountReceipts.amount').lean(),
      getLegacyAccountSales(businessId, { customerIds: [...legacyCustomers.keys()] }),
    ]);
    const rows = native.map(sale => {
      const paid = roundAmount((sale.accountReceipts ?? []).reduce(
        (sum, receipt) => sum + receipt.amount, sale.initialPayment ?? sale.total,
      ));
      return {
        id: String(sale._id), customerId: String(sale.customerId),
        displayNumber: String(sale.ticketNumber ?? String(sale._id).slice(-6)),
        createdAt: sale.createdAt as Date | null, balance: roundAmount(sale.total - paid), hasPayments: paid > 0,
      };
    });
    for (const sale of legacy) {
      const customerId = legacyCustomers.get(sale.customerId);
      if (!customerId) continue;
      rows.push({
        id: sale.id, customerId, displayNumber: sale.displayNumber, createdAt: sale.saleDate,
        balance: sale.balance, hasPayments: sale.paid > 0,
      });
    }
    return rows.filter(row => row.balance > 0)
      .sort((a, b) => (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0) || a.id.localeCompare(b.id))
      .map(row => ({ ...row, customerName: names.get(row.customerId) }));
  }

  async recordDsiAccountReceipt(
    businessId: string,
    customerId: string,
    userId: string,
    input: { movementId: number; reference: string; method: SinglePaymentMethod; amount: number },
  ) {
    const owner = new Types.ObjectId(businessId);
    const customer = await Customer.findOne({ _id: customerId, businessId: owner }).select('dsiId').lean();
    if (!customer?.dsiId) throw new AppError('Venta histórica no encontrada', 404);
    const db = Customer.db.db!;
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const movement = await db.collection('sales').findOne({
          businessId: owner,
          source: 'dsi',
          IdEntidad: customer.dsiId,
          IdMovimiento: input.movementId,
          Tipo: 'F',
          FechaBaja: null,
        }, { session });
        if (!movement) throw new AppError('Venta histórica no encontrada', 404);

        const milanReceipts = (movement.milanAccountReceipts ?? []) as Array<{
          reference: string;
          method: SinglePaymentMethod;
          amount: number;
          sessionId: Types.ObjectId;
          userId: Types.ObjectId;
          createdAt: Date;
        }>;
        const duplicate = milanReceipts.find(
          (receipt: { reference: string }) => receipt.reference === input.reference,
        );
        if (duplicate) {
          if (duplicate.amount !== input.amount || duplicate.method !== input.method) {
            throw new AppError('El identificador ya corresponde a otro cobro', 409);
          }
          return;
        }

        const links = accountLinks(movement);
        const activeIds = async (type: 'P' | 'C') => {
          const ids = links.filter(link => link.Tipo === type).map(link => link.IdImputacion);
          if (!ids.length) return new Set<number>();
          const records = await db.collection(type === 'P' ? 'receipts' : 'sales').find({
            businessId: owner, source: 'dsi', IdEntidad: customer.dsiId,
            IdMovimiento: { $in: ids }, FechaBaja: null,
            ...(type === 'C' ? { Tipo: 'C' } : {}),
          }, { session, projection: { IdMovimiento: 1 } }).toArray();
          return new Set(records.map(row => row.IdMovimiento));
        };
        const receiptSet = await activeIds('P');
        const creditSet = await activeIds('C');
        const active = links.filter(link => link.Tipo === 'P'
          ? receiptSet.has(link.IdImputacion) : link.Tipo === 'C' && creditSet.has(link.IdImputacion));
        const historicalPaid = roundAmount(active.reduce((sum, link) => sum + Number(link.Importe ?? 0), 0));
        const milanPaid = milanReceipts.reduce(
          (sum: number, receipt) => sum + Number(receipt.amount ?? 0),
          0,
        );
        const balance = roundAmount(Number(movement.ImpTotal) - historicalPaid - milanPaid);
        const amount = roundAmount(input.amount);
        if (amount <= 0 || amount > balance) throw new AppError('El importe supera el saldo pendiente o es inválido', 400);

        const cash = await CashRegisterSession.findOne({ businessId, status: 'open' }).session(session);
        if (!cash) throw new AppError('Abrí la caja antes de registrar el cobro', 409);
        const receipt = {
          reference: input.reference,
          method: input.method,
          amount,
          sessionId: cash._id,
          userId: new Types.ObjectId(userId),
          createdAt: new Date(),
        };
        await db.collection('sales').updateOne(
          { _id: movement._id, businessId: owner },
          { $set: { milanAccountReceipts: [...milanReceipts, receipt] } },
          { session },
        );
        cash.paymentTotals = mergePaymentTotals(cash.paymentTotals, { [input.method]: amount });
        if (input.method === 'cash') cash.expectedCash = roundAmount(cash.expectedCash + amount);
        await cash.save({ session });
      });
    } finally {
      await session.endSession();
    }
  }

  async listCustomers(businessId: string, options: { search?: string; includeArchived?: boolean }) {
    const query: Record<string, unknown> = {
      businessId,
      ...(options.includeArchived ? {} : activeCustomerFilter),
    };
    const search = options.search?.trim();

    if (search) {
      const expression = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      query.$or = [
        { name: expression },
        { email: expression },
        { phone: expression },
        { documentNumber: expression },
      ];
    }

    const customers = await Customer.find(query).sort({ updatedAt: -1, createdAt: -1 });
    const customerIds = customers.map((customer) => customer._id);
    const summaries = customerIds.length
      ? await Sale.aggregate([
          {
            $match: {
              businessId: new Types.ObjectId(businessId),
              customerId: { $in: customerIds },
              source: { $ne: 'dsi' },
              $or: [{ status: 'completed' }, { status: { $exists: false } }],
            },
          },
          {
            $group: {
              _id: '$customerId',
              purchasesCount: { $sum: 1 },
              invoiceACount: {
                $sum: {
                  $cond: [{ $eq: ['$fiscalInvoice.voucherType', 1] }, 1, 0],
                },
              },
              totalSpent: { $sum: '$total' },
              outstandingBalance: {
                $sum: {
                  $max: [
                    0,
                    {
                      $subtract: [
                        '$total',
                        {
                          $add: [
                            { $ifNull: ['$initialPayment', '$total'] },
                            { $sum: { $ifNull: ['$accountReceipts.amount', []] } },
                          ],
                        },
                      ],
                    },
                  ],
                },
              },
              lastPurchaseAt: { $max: '$createdAt' },
            },
          },
        ])
      : [];
    const summaryMap = new Map(
      summaries.map((summary) => [
        String(summary._id),
        {
          purchasesCount: Number(summary.purchasesCount ?? 0),
          invoiceACount: Number(summary.invoiceACount ?? 0),
          totalSpent: Number(summary.totalSpent ?? 0),
          outstandingBalance: Number(summary.outstandingBalance ?? 0),
          lastPurchaseAt: summary.lastPurchaseAt ?? null,
        },
      ]),
    );
    const legacyIds = customers.flatMap(customer => customer.dsiId == null ? [] : [customer.dsiId]);
    const legacyById = await getLegacyAccountSummaries(businessId, legacyIds);
    for (const customer of customers) {
      if (customer.dsiId == null) continue;
      const legacy = legacyById.get(customer.dsiId);
      if (!legacy) continue;
      const native = summaryMap.get(String(customer._id)) ?? {
        purchasesCount: 0,
        invoiceACount: 0,
        totalSpent: 0,
        outstandingBalance: 0,
        lastPurchaseAt: null,
      };
      native.purchasesCount += Number(legacy.purchasesCount ?? 0);
      native.totalSpent += Number(legacy.totalSpent ?? 0);
      native.outstandingBalance += Number(legacy.outstandingBalance ?? 0);
      if (legacy.lastPurchaseAt && (!native.lastPurchaseAt || legacy.lastPurchaseAt > native.lastPurchaseAt)) {
        native.lastPurchaseAt = legacy.lastPurchaseAt;
      }
      summaryMap.set(String(customer._id), native);
    }

    const sources = await getSourceProfiles(businessId, customers);
    return customers.map(customer => mapCustomer(customer, summaryMap.get(String(customer._id)), sources.get(customer.dsiId ?? -1)));
  }

  async getCustomer(businessId: string, customerId: string) {
    const customer = await Customer.findOne({ _id: customerId, businessId });

    if (!customer) {
      throw new AppError('Cliente no encontrado', 404);
    }

    const [summary] = await Sale.aggregate([
      {
        $match: {
          businessId: new Types.ObjectId(businessId),
          customerId: new Types.ObjectId(customerId),
          source: { $ne: 'dsi' },
          $or: [{ status: 'completed' }, { status: { $exists: false } }],
        },
      },
      {
        $group: {
          _id: '$customerId',
          purchasesCount: { $sum: 1 },
          invoiceACount: {
            $sum: {
              $cond: [{ $eq: ['$fiscalInvoice.voucherType', 1] }, 1, 0],
            },
          },
          totalSpent: { $sum: '$total' },
          outstandingBalance: {
            $sum: {
              $max: [
                0,
                {
                  $subtract: [
                    '$total',
                    {
                      $add: [
                        { $ifNull: ['$initialPayment', '$total'] },
                        { $sum: { $ifNull: ['$accountReceipts.amount', []] } },
                      ],
                    },
                  ],
                },
              ],
            },
          },
          lastPurchaseAt: { $max: '$createdAt' },
        },
      },
    ]);

    const legacy = customer.dsiId == null
      ? null
      : (await getLegacyAccountSummaries(businessId, [customer.dsiId])).get(customer.dsiId) ?? null;
    const mergedSummary = legacy ? {
      purchasesCount: Number(summary?.purchasesCount ?? 0) + Number(legacy.purchasesCount ?? 0),
      invoiceACount: Number(summary?.invoiceACount ?? 0),
      totalSpent: Number(summary?.totalSpent ?? 0) + Number(legacy.totalSpent ?? 0),
      outstandingBalance: Number(summary?.outstandingBalance ?? 0) + Number(legacy.outstandingBalance ?? 0),
      lastPurchaseAt: legacy.lastPurchaseAt && (!summary?.lastPurchaseAt || legacy.lastPurchaseAt > summary.lastPurchaseAt)
        ? legacy.lastPurchaseAt
        : summary?.lastPurchaseAt ?? null,
    } : summary;
    const sources = await getSourceProfiles(businessId, [customer]);
    return mapCustomer(customer, mergedSummary, sources.get(customer.dsiId ?? -1));
  }

  async getDsiHistory(businessId: string, customerId: string, series: 'ventas' | 'recibos', before?: number) {
    const owner = new Types.ObjectId(businessId);
    const customer = await Customer.findOne({ _id: customerId, businessId: owner }).select('dsiId').lean();
    if (!customer?.dsiId) throw new AppError('Ficha DSI no encontrada', 404);
    const db = Customer.db.db!;
    const profile = (await Customer.findOne({ _id: customerId, businessId: owner }).select('legacyDsi').lean())?.legacyDsi ?? null;
    const filter = { businessId: owner, IdEntidad: customer.dsiId };
    const history = db.collection(series === 'ventas' ? 'sales' : 'receipts');
    const sourceFilter = series === 'ventas' ? { source: 'dsi' } : { source: 'dsi' };
    Object.assign(filter, sourceFilter);
    const [count, records] = await Promise.all([
      history.countDocuments(filter),
      history.find(
        { ...filter, ...(before === undefined ? {} : { IdMovimiento: { $lt: before } }) },
        { projection: { businessId: 0, signature: 0 } },
      ).sort({ IdMovimiento: -1 }).limit(26).toArray(),
    ]);
    const page = records.slice(0, 25);
    const items = (series === 'ventas' ? await withHistoricalSaleLines(page) : page).map(({ _id, ...record }) => record);
    if (series === 'recibos') {
      return { profile, count, items, next: records.length === 26 ? records[24].IdMovimiento : null };
    }

    const links = items.flatMap(record => (record.imputaciones ?? []) as Array<{ Tipo: string; IdImputacion: number; Importe: number }>);
    const linkedIds = (type: string) => links.filter(link => link.Tipo === type).map(link => link.IdImputacion);
    const [receipts, credits] = await Promise.all([
      db.collection('receipts').distinct('IdMovimiento', { ...filter, FechaBaja: null, IdMovimiento: { $in: linkedIds('P') } }),
      history.distinct('IdMovimiento', { ...filter, Tipo: 'C', FechaBaja: null, IdMovimiento: { $in: linkedIds('C') } }),
    ]);
    const receiptIds = new Set(receipts), creditIds = new Set(credits);
    const withBalances = items.map(record => {
      if (record.Tipo !== 'F' || record.FechaBaja) return record;
      const applied = (record.imputaciones ?? []) as typeof links;
      const sumApplied = (type: string, ids: Set<unknown>) =>
        roundAmount(applied.filter(link => link.Tipo === type && ids.has(link.IdImputacion))
          .reduce((sum, link) => sum + link.Importe, 0));
      const collected = sumApplied('P', receiptIds);
      const credited = sumApplied('C', creditIds);
      return { ...record, collected, credited, difference: roundAmount(record.ImpTotal - collected - credited) };
    });
    return { profile, count, items: withBalances, next: records.length === 26 ? records[24].IdMovimiento : null };
  }

  async createCustomer(businessId: string, input: CustomerInput, userId?: string) {
    const payload = buildCustomerPayload(input, { includeDefaults: true });

    if (!payload.name) {
      throw new AppError('El nombre del cliente es obligatorio', 400);
    }

    const operator = userId ? await User.findOne({ _id: userId, businessId }).select('name').lean() : null;
    const [customer] = await Customer.create([
      {
        businessId,
        ...payload,
        profile: input.profile,
        createdByName: operator?.name,
      },
    ]);

    return mapCustomer(customer);
  }

  async updateCustomer(businessId: string, customerId: string, input: CustomerInput & { inactive?: boolean }) {
    const $set: Record<string, unknown> = {};
    const $unset: Record<string, ''> = {};

    if (input.inactive !== undefined) $set.inactive = input.inactive;

    if ('name' in input) {
      const name = cleanString(input.name);

      if (!name) {
        throw new AppError('El nombre del cliente es obligatorio', 400);
      }

      $set.name = name;
    }

    for (const key of ['email', 'phone', 'documentNumber', 'address', 'notes'] as const) {
      if (key in input) {
        const value = cleanString(input[key]);

        if (value) {
          $set[key] = value;
        } else {
          $unset[key] = '';
        }
      }
    }

    for (const [key, value] of Object.entries(input.profile ?? {})) {
      $set['profile.' + key] = value;
    }

    if ('documentType' in input) {
      if (input.documentType) {
        $set.documentType = input.documentType;
      } else {
        $unset.documentType = '';
      }
    }

    if ('conditionIvaReceptorId' in input) {
      if (input.conditionIvaReceptorId) {
        $set.conditionIvaReceptorId = input.conditionIvaReceptorId;
      } else {
        $unset.conditionIvaReceptorId = '';
      }
    }

    if (!Object.keys($set).length && !Object.keys($unset).length) {
      throw new AppError('Enviá al menos un campo para actualizar', 400);
    }

    const customer = await Customer.findOneAndUpdate(
      { _id: customerId, businessId },
      {
        ...(Object.keys($set).length ? { $set } : {}),
        ...(Object.keys($unset).length ? { $unset } : {}),
      },
      { new: true },
    );

    if (!customer) {
      throw new AppError('Cliente no encontrado', 404);
    }

    const sources = await getSourceProfiles(businessId, [customer]);
    return mapCustomer(customer, undefined, sources.get(customer.dsiId ?? -1));
  }

  async deactivateCustomer(businessId: string, customerId: string) {
    const customer = await Customer.findOneAndUpdate(
      { _id: customerId, businessId },
      { $set: { inactive: true } },
    );
    if (!customer) throw new AppError('Cliente no encontrado', 404);
  }
}

export const customersService = new CustomersService();
