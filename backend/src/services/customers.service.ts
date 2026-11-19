import { Types } from 'mongoose';
import { Customer, type ICustomer } from '../models/Customer';
import { Sale } from '../models/Sale';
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

export class CustomersService {
  async listCustomers(businessId: string, options: { search?: string }) {
    const query: Record<string, unknown> = {
      businessId,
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

    return customers.map((customer) => mapCustomer(customer, summaryMap.get(String(customer._id))));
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

    return mapCustomer(customer, summary);
  }

  async createCustomer(businessId: string, input: CustomerInput) {
    const payload = buildCustomerPayload(input, { includeDefaults: true });

    if (!payload.name) {
      throw new AppError('El nombre del cliente es obligatorio', 400);
    }

    const [customer] = await Customer.create([
      {
        businessId,
        ...payload,
      },
    ]);

    return mapCustomer(customer);
  }

  async updateCustomer(businessId: string, customerId: string, input: CustomerInput) {
    const $set: Record<string, unknown> = {};
    const $unset: Record<string, ''> = {};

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

    return mapCustomer(customer);
  }

  async deleteCustomer(businessId: string, customerId: string) {
    const customer = await Customer.findOneAndDelete({ _id: customerId, businessId });

    if (!customer) {
      throw new AppError('Cliente no encontrado', 404);
    }
  }
}

export const customersService = new CustomersService();
