import { Types } from 'mongoose';
import { Customer, activeCustomerFilter, type ICustomer } from '../models/Customer';
import { User } from '../models/User';
import { legacyCustomerProfile, type CustomerProfile } from '../utils/customer-profile';
import { Sale } from '../models/Sale';
import { roundAmount } from '../utils/sales';
import { AppError } from '../utils/appError';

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
  const docs = await Customer.db.db!.collection('dsi_clientes')
    .find({ businessId: new Types.ObjectId(businessId), Id: { $in: ids } }).toArray();
  return new Map(docs.map(doc => [Number(doc.Id), doc]));
}

export class CustomersService {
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
          lastPurchaseAt: summary.lastPurchaseAt ?? null,
        },
      ]),
    );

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
          lastPurchaseAt: { $max: '$createdAt' },
        },
      },
    ]);

    const sources = await getSourceProfiles(businessId, [customer]);
    return mapCustomer(customer, summary, sources.get(customer.dsiId ?? -1));
  }

  async getDsiHistory(businessId: string, customerId: string, series: 'ventas' | 'recibos', before?: number) {
    const owner = new Types.ObjectId(businessId);
    const customer = await Customer.findOne({ _id: customerId, businessId: owner }).select('dsiId').lean();
    if (!customer?.dsiId) throw new AppError('Ficha DSI no encontrada', 404);
    const db = Customer.db.db!;
    const profile = await db.collection('dsi_clientes').findOne(
      { businessId: owner, Id: customer.dsiId },
      { projection: { _id: 0, businessId: 0, signature: 0 } },
    );
    const filter = { businessId: owner, IdEntidad: customer.dsiId };
    const history = db.collection('dsi_' + series);
    const [count, records] = await Promise.all([
      history.countDocuments(filter),
      history.find(
        { ...filter, ...(before === undefined ? {} : { IdMovimiento: { $lt: before } }) },
        { projection: { _id: 0, businessId: 0, signature: 0 } },
      ).sort({ IdMovimiento: -1 }).limit(26).toArray(),
    ]);
    const items = records.slice(0, 25);
    if (series === 'recibos') {
      return { profile, count, items, next: records.length === 26 ? records[24].IdMovimiento : null };
    }

    const links = items.flatMap(record => (record.imputaciones ?? []) as Array<{ Tipo: string; IdImputacion: number; Importe: number }>);
    const linkedIds = (type: string) => links.filter(link => link.Tipo === type).map(link => link.IdImputacion);
    const [receipts, credits] = await Promise.all([
      db.collection('dsi_recibos').distinct('IdMovimiento', { ...filter, FechaBaja: null, IdMovimiento: { $in: linkedIds('P') } }),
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
