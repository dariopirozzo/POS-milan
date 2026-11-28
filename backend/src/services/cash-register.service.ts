import { summarizeHistoricalCash } from './cash-history.service';
import { salesHistoryRange } from './sales-history.service';
import { Types } from 'mongoose';
import { CashRegisterSession } from '../models/CashRegisterSession';
import { Product } from '../models/Product';
import { Sale } from '../models/Sale';
import { SaleItem } from '../models/SaleItem';
import { User } from '../models/User';
import { notificationsService } from './notifications.service';
import { AppError } from '../utils/appError';
import {
  SINGLE_PAYMENT_METHODS,
  type SinglePaymentMethod,
  getInitialBreakdown,
  mergePaymentTotals,
  emptyPaymentTotals,
  roundAmount,
} from '../utils/sales';

async function mapOperator(userId?: Types.ObjectId | string | null) {
  if (!userId) {
    return null;
  }

  const user = await User.findById(userId).select('name email');

  if (!user) {
    return null;
  }

  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
  };
}

function buildClosureTicketPayload(input: {
  sessionId: string;
  openedAt: Date;
  closedAt: Date;
  openingCash: number;
  expectedCash: number;
  actualCash: number;
  difference: number;
  salesCount: number;
  salesTotal: number;
  paymentTotals: ReturnType<typeof emptyPaymentTotals>;
  supplierPaymentTotals: ReturnType<typeof emptyPaymentTotals>;
  operator: { id: string; name: string; email: string } | null;
}) {
  return {
    type: 'cash_register_closure',
    sessionId: input.sessionId,
    openedAt: input.openedAt.toISOString(),
    closedAt: input.closedAt.toISOString(),
    operator: input.operator,
    openingCash: input.openingCash,
    expectedCash: input.expectedCash,
    actualCash: input.actualCash,
    difference: input.difference,
    salesCount: input.salesCount,
    salesTotal: input.salesTotal,
    paymentTotals: input.paymentTotals,
    supplierPaymentTotals: input.supplierPaymentTotals,
  };
}

function mapSession(session: {
  _id: unknown;
  status: string;
  openingCash: number;
  expectedCash: number;
  actualCash?: number | null;
  difference?: number | null;
  salesCount: number;
  salesTotal: number;
  paymentTotals: ReturnType<typeof emptyPaymentTotals>;
  supplierPaymentTotals: ReturnType<typeof emptyPaymentTotals>;
  supplierPayments?: Array<{
    id: string;
    supplierName: string;
    amount: number;
    paymentMethod: SinglePaymentMethod;
    note?: string;
    createdAt: Date;
    createdByUserId: Types.ObjectId | string;
  }>;
  openedAt: Date;
  closedAt?: Date | null;
  closureTicketPayload?: Record<string, unknown> | null;
}) {
  return {
    id: String(session._id),
    status: session.status,
    openingCash: roundAmount(session.openingCash ?? 0),
    expectedCash: roundAmount(session.expectedCash ?? 0),
    actualCash: session.actualCash == null ? null : roundAmount(session.actualCash),
    difference: session.difference == null ? null : roundAmount(session.difference),
    salesCount: Number(session.salesCount ?? 0),
    salesTotal: roundAmount(session.salesTotal ?? 0),
    paymentTotals: {
      cash: roundAmount(session.paymentTotals?.cash ?? 0),
      transfer: roundAmount(session.paymentTotals?.transfer ?? 0),
      credit_card: roundAmount(session.paymentTotals?.credit_card ?? 0),
      debit_card: roundAmount(session.paymentTotals?.debit_card ?? 0),
    },
    supplierPaymentTotals: {
      cash: roundAmount(session.supplierPaymentTotals?.cash ?? 0),
      transfer: roundAmount(session.supplierPaymentTotals?.transfer ?? 0),
      credit_card: roundAmount(session.supplierPaymentTotals?.credit_card ?? 0),
      debit_card: roundAmount(session.supplierPaymentTotals?.debit_card ?? 0),
    },
    supplierPayments: (session.supplierPayments ?? []).map((payment) => ({
      id: payment.id,
      supplierName: payment.supplierName,
      amount: roundAmount(payment.amount ?? 0),
      paymentMethod: payment.paymentMethod,
      note: payment.note?.trim() || null,
      createdAt: payment.createdAt,
      createdByUserId: String(payment.createdByUserId),
    })),
    openedAt: session.openedAt,
    closedAt: session.closedAt ?? null,
    closureTicketPayload: session.closureTicketPayload ?? null,
  };
}

export class CashRegisterService {
  private startOfBusinessDay(now = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: process.env.BUSINESS_TIMEZONE || 'America/Argentina/Buenos_Aires',
      year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(now);
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    const utcGuess = Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day), 0, 0, 0);
    const offsetParts = new Intl.DateTimeFormat('en-US', {
      timeZone: process.env.BUSINESS_TIMEZONE || 'America/Argentina/Buenos_Aires',
      timeZoneName: 'longOffset', hour: '2-digit',
    }).formatToParts(new Date(utcGuess));
    const offset = offsetParts.find((part) => part.type === 'timeZoneName')?.value ?? 'GMT-03:00';
    const match = /GMT([+-])(\d{2}):(\d{2})/.exec(offset);
    const offsetMinutes = match ? (match[1] === '+' ? 1 : -1) * (Number(match[2]) * 60 + Number(match[3])) : -180;
    return new Date(utcGuess - offsetMinutes * 60_000);
  }

  async closeExpiredSessions(now = new Date()) {
    const cutoff = this.startOfBusinessDay(now);
    const sessions = await CashRegisterSession.find({ status: 'open', openedAt: { $lt: cutoff } });
    const closedIds: string[] = [];

    for (const session of sessions) {
      const closedAt = cutoff;
      const actualCash = roundAmount(session.expectedCash);
      session.status = 'closed';
      session.closeTrigger = 'scheduled';
      session.actualCash = actualCash;
      session.difference = 0;
      session.closedAt = closedAt;
      session.closureTicketPayload = buildClosureTicketPayload({
        sessionId: String(session._id), openedAt: session.openedAt, closedAt,
        openingCash: session.openingCash, expectedCash: session.expectedCash,
        actualCash, difference: 0, salesCount: session.salesCount, salesTotal: session.salesTotal,
        paymentTotals: session.paymentTotals, supplierPaymentTotals: session.supplierPaymentTotals,
        operator: null,
      });
      await session.save();
      closedIds.push(String(session._id));
    }

    return { cutoff: cutoff.toISOString(), closedCount: closedIds.length, closedIds };
  }

  async getSummaryByRange(businessId: string, from: string, to: string, entryLimit?: number) {
    const { start, end } = salesHistoryRange(from, to);
    const businessObjectId = new Types.ObjectId(businessId);
    // Include sessions that started before the range but were still open during it.
    const openingFilter = {
      businessId: businessObjectId,
      openedAt: { $lte: end },
      $or: [{ closedAt: null }, { closedAt: { $gte: start } }],
    };

    const [
      salesSummary,
      cashInSummary,
      supplierExpenseSummary,
      recentSales,
      accountEntries,
      recentOpenings,
      openingAmounts,
      recentSupplierPayments,
      closureSessions,
      historicalCash,
      recordedClosures,
    ] = await Promise.all([
      Sale.aggregate([
        {
          $match: {
            businessId: businessObjectId,
            source: { $ne: 'dsi' },
            createdAt: { $gte: start, $lte: end },
            $or: [{ status: 'completed' }, { status: { $exists: false } }],
          },
        },
        {
          $group: {
            _id: null,
            salesTotal: { $sum: '$total' },
            salesCount: { $sum: 1 },
            withoutSessionCount: { $sum: { $cond: [{ $eq: [{ $ifNull: ['$cashRegisterSessionId', null] }, null] }, 1, 0] } },
            withoutSessionTotal: { $sum: { $cond: [{ $eq: [{ $ifNull: ['$cashRegisterSessionId', null] }, null] }, '$total', 0] } },
          },
        },
      ]),
      Sale.aggregate([
        {
          $match: {
            businessId: businessObjectId,
            source: { $ne: 'dsi' },
            createdAt: { $gte: start, $lte: end },
            $or: [{ status: 'completed' }, { status: { $exists: false } }],
          },
        },
        { $unwind: '$paymentBreakdown' },
        { $unionWith: {
          coll: Sale.collection.name,
          pipeline: [
            { $match: { businessId: businessObjectId, source: { $ne: 'dsi' }, 'accountReceipts.createdAt': { $gte: start, $lte: end } } },
            { $unwind: '$accountReceipts' },
            { $match: { 'accountReceipts.createdAt': { $gte: start, $lte: end } } },
            { $project: { paymentBreakdown: '$accountReceipts' } },
          ],
        } },
        {
          $group: {
            _id: '$paymentBreakdown.method',
            amount: { $sum: '$paymentBreakdown.amount' },
          },
        },
      ]),
      CashRegisterSession.aggregate([
        { $match: { businessId: businessObjectId } },
        { $unwind: { path: '$supplierPayments', preserveNullAndEmptyArrays: false } },
        {
          $match: {
            'supplierPayments.createdAt': { $gte: start, $lte: end },
          },
        },
        {
          $group: {
            _id: '$supplierPayments.paymentMethod',
            amount: { $sum: '$supplierPayments.amount' },
          },
        },
      ]),
      Sale.find({
        businessId: businessObjectId,
        source: { $ne: 'dsi' },
        createdAt: { $gte: start, $lte: end },
        $or: [{ status: 'completed' }, { status: { $exists: false } }],
      })
        .sort({ createdAt: -1 })
        .limit(entryLimit ?? 50)
        .select('_id createdAt total initialPayment paymentMethod ticketNumber'),
      Sale.aggregate([
        { $match: { businessId: businessObjectId, source: { $ne: 'dsi' }, 'accountReceipts.createdAt': { $gte: start, $lte: end } } },
        { $unwind: '$accountReceipts' },
        { $match: { 'accountReceipts.createdAt': { $gte: start, $lte: end } } },
        { $sort: { 'accountReceipts.createdAt': -1 } },
        { $limit: entryLimit ?? 50 },
        { $project: { ticketNumber: 1, receipt: '$accountReceipts' } },
      ]),
      CashRegisterSession.find(openingFilter)
        .sort({ openedAt: -1 })
        .limit(entryLimit ?? 20)
        .select('_id openedAt openingCash openedByUserId'),
      CashRegisterSession.aggregate<{ amount: number }>([
        { $match: openingFilter },
        { $group: { _id: null, amount: { $sum: '$openingCash' } } },
      ]),
      CashRegisterSession.aggregate([
        { $match: { businessId: businessObjectId } },
        { $unwind: { path: '$supplierPayments', preserveNullAndEmptyArrays: false } },
        {
          $match: {
            'supplierPayments.createdAt': { $gte: start, $lte: end },
          },
        },
        { $sort: { 'supplierPayments.createdAt': -1 } },
        {
          $project: {
            _id: 0,
            sessionId: '$_id',
            payment: '$supplierPayments',
          },
        },
        { $limit: entryLimit ?? 50 },
      ]),
      CashRegisterSession.find({
        businessId: businessObjectId,
        status: 'closed',
        closedAt: { $gte: start, $lte: end },
      })
        .sort({ closedAt: -1, openedAt: -1 })
        .limit(entryLimit ?? 100),
      summarizeHistoricalCash(businessObjectId, from, to),
      CashRegisterSession.aggregate([
        { $match: { businessId: businessObjectId, status: 'closed', closedAt: { $gte: start, $lte: end }, actualCash: { $type: 'number' } } },
        { $group: { _id: null, amount: { $sum: '$actualCash' }, count: { $sum: 1 } } },
      ]),
    ]);

    const paymentTotals = emptyPaymentTotals();
    for (const row of cashInSummary) {
      if (row?._id && row._id in paymentTotals) {
        paymentTotals[row._id as keyof typeof paymentTotals] = roundAmount(Number(row.amount ?? 0));
      }
    }

    const supplierPaymentTotals = emptyPaymentTotals();
    for (const row of supplierExpenseSummary) {
      if (row?._id && row._id in supplierPaymentTotals) {
        supplierPaymentTotals[row._id as keyof typeof supplierPaymentTotals] = roundAmount(
          Number(row.amount ?? 0),
        );
      }
    }

    const openingTotal = roundAmount(openingAmounts[0]?.amount ?? 0);
    const salesTotal = roundAmount(Number(salesSummary[0]?.salesTotal ?? 0));
    const salesCount = Number(salesSummary[0]?.salesCount ?? 0);
    const expenseTotal = roundAmount(
      supplierPaymentTotals.cash +
        supplierPaymentTotals.transfer +
        supplierPaymentTotals.credit_card +
        supplierPaymentTotals.debit_card,
    );
    const collections = Object.values(paymentTotals).reduce((sum, amount) => sum + amount, 0);
    const cashNet = roundAmount(collections - expenseTotal);
    const incomeTotal = roundAmount(collections + openingTotal);

    const incomeEntries = [
      ...recentSales.filter(sale => sale.initialPayment !== 0).map((sale) => ({
        id: String(sale._id),
        type: 'sale' as const,
        title: `Venta #${sale.ticketNumber ?? String(sale._id).slice(-6).toUpperCase()}`,
        subtitle: String(sale.paymentMethod ?? 'cash'),
        amount: roundAmount(Number(sale.initialPayment ?? sale.total ?? 0)),
        createdAt: sale.createdAt,
      })),
      ...accountEntries.map(({ _id, ticketNumber, receipt }) => ({
        id: 'receipt-' + receipt.reference,
        type: 'sale' as const,
        title: `Cobro de venta #${ticketNumber ?? String(_id).slice(-6)}`,
        subtitle: receipt.method,
        amount: receipt.amount,
        createdAt: receipt.createdAt,
      })),
      ...recentOpenings.map((session) => ({
        id: `opening-${String(session._id)}`,
        type: 'opening' as const,
        title: 'Caja inicial',
        subtitle: 'Apertura',
        amount: roundAmount(Number(session.openingCash ?? 0)),
        createdAt: session.openedAt,
      })),
    ]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, entryLimit ?? 50);

    const expenseEntries = recentSupplierPayments.map((row) => ({
      id: String(row.payment?.id ?? `${row.sessionId}`),
      type: 'supplier_payment' as const,
      title: `Pago proveedor: ${String(row.payment?.supplierName ?? 'Proveedor')}`,
      subtitle: String(row.payment?.paymentMethod ?? 'cash'),
      amount: roundAmount(Number(row.payment?.amount ?? 0)),
      createdAt: row.payment?.createdAt,
      note: row.payment?.note ?? null,
    }));

    const closures = closureSessions.map((session) => mapSession(session));

    return {
      from: start.toISOString(),
      to: end.toISOString(),
      salesTotal,
      salesCount,
      openingTotal,
      incomeTotal,
      expenseTotal,
      paymentTotals,
      supplierPaymentTotals,
      cashNet,
      incomes: incomeEntries,
      expenses: expenseEntries,
      closures,
      historicalCash,
      salesWithoutSession: {
        count: Number(salesSummary[0]?.withoutSessionCount ?? 0),
        total: roundAmount(salesSummary[0]?.withoutSessionTotal ?? 0),
      },
      closedCashTotal: roundAmount((recordedClosures[0]?.amount ?? 0) + historicalCash.closedTotal),
      closedCashCount: (recordedClosures[0]?.count ?? 0) + historicalCash.closedCount,
    };
  }

  async getMonthlySummary(businessId: string, year: number, month: number) {
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      throw new AppError('Año inválido', 400);
    }
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      throw new AppError('Mes inválido', 400);
    }

    const from = `${year}-${String(month).padStart(2, '0')}-01`;
    const lastDay = new Date(year, month, 0).getDate();
    const to = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

    return this.getSummaryByRange(businessId, from, to);
  }

  async getOverview(businessId: string) {
    const currentSessionDoc = await CashRegisterSession.findOne({ businessId, status: 'open' }).sort({ openedAt: -1 });

    return {
      currentSession: currentSessionDoc ? mapSession(currentSessionDoc) : null,
      currentSessionSummary: this.getCurrentSessionSummary(currentSessionDoc),
    };
  }

  async openSession(
    businessId: string,
    userId: string,
    openingCash = 0,
    options?: { trigger?: 'manual' | 'automatic' },
  ) {
    const existing = await CashRegisterSession.findOne({ businessId, status: 'open' });

    if (existing) {
      throw new AppError('Ya existe una sesión de caja abierta', 409);
    }

    const session = await CashRegisterSession.create({
      businessId,
      openedByUserId: userId,
      openingCash: roundAmount(openingCash),
      expectedCash: roundAmount(openingCash),
      salesCount: 0,
      salesTotal: 0,
      paymentTotals: emptyPaymentTotals(),
      supplierPaymentTotals: emptyPaymentTotals(),
      supplierPayments: [],
      openedAt: new Date(),
    });

    if (options?.trigger === 'automatic') {
      const operator = await mapOperator(userId);
      const operatorName = operator?.name?.trim() || 'Un usuario';

      await notificationsService.createSystemNotification({
        businessId,
        severity: 'info',
        category: 'cash_register',
        title: 'Caja abierta automáticamente',
        body: `${operatorName} abrió la caja automáticamente desde POS para continuar una venta.`,
        actionLabel: 'Ver caja',
        actionPath: '/cash-register',
      });
    }

    return mapSession(session);
  }

  async closeSession(businessId: string, sessionId: string, userId: string, actualCash?: number) {
    const session = await CashRegisterSession.findOne({ _id: sessionId, businessId, status: 'open' });

    if (!session) {
      throw new AppError('No se encontró una sesión de caja abierta', 404);
    }

    const roundedActualCash =
      actualCash == null ? roundAmount(session.expectedCash) : roundAmount(actualCash);
    const difference = roundAmount(roundedActualCash - session.expectedCash);
    const operator = await mapOperator(userId);
    const closedAt = new Date();

    session.status = 'closed';
    session.closeTrigger = 'manual';
    session.closedByUserId = new Types.ObjectId(userId);
    session.actualCash = roundedActualCash;
    session.difference = difference;
    session.closedAt = closedAt;
    session.closureTicketPayload = buildClosureTicketPayload({
      sessionId: String(session._id),
      openedAt: session.openedAt,
      closedAt,
      openingCash: session.openingCash,
      expectedCash: session.expectedCash,
      actualCash: roundedActualCash,
      difference,
      salesCount: session.salesCount,
      salesTotal: session.salesTotal,
      paymentTotals: session.paymentTotals,
      supplierPaymentTotals: session.supplierPaymentTotals,
      operator,
    });

    await session.save();

    return {
      ...(mapSession(session)),
      operator,
    };
  }

  async listClosures(businessId: string, limit = 100) {
    const sessions = await CashRegisterSession.find({ businessId, status: 'closed' })
      .sort({ closedAt: -1, openedAt: -1 })
      .limit(limit);

    return sessions.map((session) => mapSession(session));
  }

  async registerSupplierPayment(
    businessId: string,
    sessionId: string,
    userId: string,
    input: {
      supplierName: string;
      amount: number;
      paymentMethod: string;
      note?: string;
    },
  ) {
    const session = await CashRegisterSession.findOne({ _id: sessionId, businessId, status: 'open' });

    if (!session) {
      throw new AppError('No se encontró una sesión de caja abierta', 404);
    }

    const supplierName = String(input.supplierName ?? '').trim();
    if (!supplierName) {
      throw new AppError('El proveedor es obligatorio', 400);
    }

    const amount = roundAmount(Number(input.amount ?? 0));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new AppError('El monto debe ser mayor a cero', 400);
    }

    const paymentMethod = String(input.paymentMethod ?? '').trim() as SinglePaymentMethod;
    if (!SINGLE_PAYMENT_METHODS.includes(paymentMethod)) {
      throw new AppError('Medio de pago inválido', 400);
    }

    const paymentRecord = {
      id: new Types.ObjectId().toString(),
      supplierName,
      amount,
      paymentMethod,
      note: String(input.note ?? '').trim() || undefined,
      createdAt: new Date(),
      createdByUserId: new Types.ObjectId(userId),
    };

    session.supplierPayments = [...(session.supplierPayments ?? []), paymentRecord];
    session.supplierPaymentTotals = mergePaymentTotals(
      session.supplierPaymentTotals ?? emptyPaymentTotals(),
      { [paymentMethod]: amount },
    );

    if (paymentMethod === 'cash') {
      session.expectedCash = roundAmount(Math.max(0, session.expectedCash - amount));
    }

    await session.save();
    return mapSession(session);
  }

  async updateSupplierPayment(
    businessId: string,
    sessionId: string,
    paymentId: string,
    userId: string,
    input: {
      supplierName: string;
      amount: number;
      paymentMethod: string;
      note?: string;
    },
  ) {
    const session = await CashRegisterSession.findOne({ _id: sessionId, businessId, status: 'open' });

    if (!session) {
      throw new AppError('No se encontró una sesión de caja abierta', 404);
    }

    const paymentIndex = (session.supplierPayments ?? []).findIndex((payment) => payment.id === paymentId);
    if (paymentIndex < 0) {
      throw new AppError('No se encontró el egreso', 404);
    }

    const supplierName = String(input.supplierName ?? '').trim();
    if (!supplierName) {
      throw new AppError('El proveedor es obligatorio', 400);
    }

    const amount = roundAmount(Number(input.amount ?? 0));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new AppError('El monto debe ser mayor a cero', 400);
    }

    const paymentMethod = String(input.paymentMethod ?? '').trim() as SinglePaymentMethod;
    if (!SINGLE_PAYMENT_METHODS.includes(paymentMethod)) {
      throw new AppError('Medio de pago inválido', 400);
    }

    const currentPayment = session.supplierPayments[paymentIndex];
    const previousCashAmount = currentPayment.paymentMethod === 'cash' ? roundAmount(currentPayment.amount) : 0;
    const nextCashAmount = paymentMethod === 'cash' ? amount : 0;

    session.supplierPaymentTotals = mergePaymentTotals(
      mergePaymentTotals(session.supplierPaymentTotals ?? emptyPaymentTotals(), {
        [currentPayment.paymentMethod]: -roundAmount(currentPayment.amount),
      }),
      { [paymentMethod]: amount },
    );

    session.expectedCash = roundAmount(session.expectedCash + previousCashAmount - nextCashAmount);

    session.supplierPayments[paymentIndex] = {
      ...currentPayment,
      supplierName,
      amount,
      paymentMethod,
      note: String(input.note ?? '').trim() || undefined,
      createdByUserId: new Types.ObjectId(userId),
    };

    await session.save();
    return mapSession(session);
  }

  async deleteSupplierPayment(businessId: string, sessionId: string, paymentId: string) {
    const session = await CashRegisterSession.findOne({ _id: sessionId, businessId, status: 'open' });

    if (!session) {
      throw new AppError('No se encontró una sesión de caja abierta', 404);
    }

    const payments = session.supplierPayments ?? [];
    const paymentToDelete = payments.find((payment) => payment.id === paymentId);
    if (!paymentToDelete) {
      throw new AppError('No se encontró el egreso', 404);
    }

    session.supplierPayments = payments.filter((payment) => payment.id !== paymentId);
    session.supplierPaymentTotals = mergePaymentTotals(session.supplierPaymentTotals ?? emptyPaymentTotals(), {
      [paymentToDelete.paymentMethod]: -roundAmount(paymentToDelete.amount),
    });

    if (paymentToDelete.paymentMethod === 'cash') {
      session.expectedCash = roundAmount(session.expectedCash + roundAmount(paymentToDelete.amount));
    }

    await session.save();
    return mapSession(session);
  }

  async getClosureDetail(businessId: string, sessionId: string) {
    const session = await CashRegisterSession.findOne({ _id: sessionId, businessId });

    if (!session) {
      throw new AppError('No se encontró la sesión de caja', 404);
    }

    const [openedBy, closedBy, sales, salesWithReceipts] = await Promise.all([
      mapOperator(session.openedByUserId),
      mapOperator(session.closedByUserId),
      Sale.find({ businessId, cashRegisterSessionId: session._id, status: { $nin: ['cancelled', 'pending_billing'] } })
        .select('ticketNumber customerSnapshot.name total discountAmount initialPayment paymentMethod paymentBreakdown createdAt')
        .sort({ createdAt: -1, _id: -1 })
        .lean(),
      Sale.find({ businessId, 'accountReceipts.sessionId': session._id })
        .select('ticketNumber customerSnapshot.name accountReceipts')
        .lean(),
    ]);
    const items = sales.length
      ? await SaleItem.find({ saleId: { $in: sales.map(sale => sale._id) } })
        .select('saleId productId productName quantity price')
        .sort({ createdAt: 1, _id: 1 })
        .lean()
      : [];
    const unnamedProducts = items.filter(item => !item.productName).map(item => item.productId);
    const products = unnamedProducts.length
      ? await Product.find({ businessId, _id: { $in: unnamedProducts } }).select('name').lean()
      : [];
    const productNames = new Map(products.map(product => [String(product._id), product.name]));
    type ClosureItem = { id: string; name: string; quantity: number; price: number; total: number };
    const itemsBySale = new Map<string, ClosureItem[]>();
    for (const item of items) {
      const saleId = String(item.saleId);
      const saleItems = itemsBySale.get(saleId) ?? [];
      saleItems.push({
        id: String(item._id),
        name: item.productName || productNames.get(String(item.productId)) || 'Producto eliminado',
        quantity: item.quantity,
        price: item.price,
        total: roundAmount(item.quantity * item.price),
      });
      itemsBySale.set(saleId, saleItems);
    }

    return {
      ...(mapSession(session)),
      openedBy,
      closedBy,
      sales: sales.map(sale => ({
        id: String(sale._id),
        ticketNumber: sale.ticketNumber ?? null,
        customerName: sale.customerSnapshot?.name ?? null,
        total: roundAmount(sale.total),
        discountAmount: roundAmount(sale.discountAmount ?? 0),
        paymentBreakdown: getInitialBreakdown(sale),
        createdAt: sale.createdAt,
        items: itemsBySale.get(String(sale._id)) ?? [],
      })),
      accountReceipts: salesWithReceipts.flatMap(sale => (sale.accountReceipts ?? [])
        .filter(receipt => String(receipt.sessionId) === String(session._id))
        .map(receipt => ({
          reference: receipt.reference,
          saleId: String(sale._id),
          ticketNumber: sale.ticketNumber ?? null,
          customerName: sale.customerSnapshot?.name ?? null,
          amount: roundAmount(receipt.amount),
          method: receipt.method,
          createdAt: receipt.createdAt,
        })))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
    };
  }

  async deleteClosure(businessId: string, sessionId: string) {
    const session = await CashRegisterSession.findOne({ _id: sessionId, businessId });

    if (!session) {
      throw new AppError('No se encontró la sesión de caja', 404);
    }

    if (session.status !== 'closed') {
      throw new AppError('Solo se pueden eliminar cierres de caja cerrados', 409);
    }

    const linkedSales = await Sale.exists({
      businessId: new Types.ObjectId(businessId),
      cashRegisterSessionId: session._id,
    });

    if (linkedSales) {
      throw new AppError(
        'No se puede eliminar este cierre porque tiene ventas asociadas. Eliminá primero esas ventas.',
        409,
      );
    }

    await CashRegisterSession.deleteOne({ _id: session._id, businessId });
  }

  private getCurrentSessionSummary(
    session: {
      openingCash?: number;
      expectedCash?: number;
      salesCount?: number;
      salesTotal?: number;
      paymentTotals?: ReturnType<typeof emptyPaymentTotals>;
      supplierPaymentTotals?: ReturnType<typeof emptyPaymentTotals>;
      openedAt?: Date;
    } | null,
  ) {
    return {
      openedAt: session?.openedAt ?? null,
      salesCount: Number(session?.salesCount ?? 0),
      salesTotal: roundAmount(session?.salesTotal ?? 0),
      paymentTotals: {
        cash: roundAmount(session?.paymentTotals?.cash ?? 0),
        transfer: roundAmount(session?.paymentTotals?.transfer ?? 0),
        credit_card: roundAmount(session?.paymentTotals?.credit_card ?? 0),
        debit_card: roundAmount(session?.paymentTotals?.debit_card ?? 0),
      },
      supplierPaymentTotals: {
        cash: roundAmount(session?.supplierPaymentTotals?.cash ?? 0),
        transfer: roundAmount(session?.supplierPaymentTotals?.transfer ?? 0),
        credit_card: roundAmount(session?.supplierPaymentTotals?.credit_card ?? 0),
        debit_card: roundAmount(session?.supplierPaymentTotals?.debit_card ?? 0),
      },
      openingCash: roundAmount(session?.openingCash ?? 0),
      expectedCash: roundAmount(session?.expectedCash ?? 0),
    };
  }
}

export const cashRegisterService = new CashRegisterService();
