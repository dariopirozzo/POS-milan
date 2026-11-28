import { Types } from 'mongoose';
import { Business } from '../models/Business';
import { DeveloperMessage, type DeveloperMessageSeverity } from '../models/DeveloperMessage';
import { NotificationDismissal } from '../models/NotificationDismissal';
import { Product } from '../models/Product';
import { Purchase } from '../models/Purchase';
import { PaymentOrder } from '../models/PaymentOrder';
import { Sale } from '../models/Sale';
import { SystemNotification, type SystemNotificationSeverity } from '../models/SystemNotification';
import { AppError } from '../utils/appError';

function toObjectId(id: string) {
  return new Types.ObjectId(id);
}

function buildId(prefix: string, value: string) {
  return `${prefix}:${value}`;
}

function isMeaningfullyAfter(left: Date, right: Date, thresholdMs = 60_000) {
  return left.getTime() - right.getTime() > thresholdMs;
}

type BillingFailureNotificationInternal = {
  id: string;
  type: 'billing_failure';
  severity: 'critical';
  title: string;
  body: string;
  createdAt: Date;
  saleId: string;
  total: number;
  invoiceType: string;
  sourceUpdatedAt: Date;
};

type LowStockNotificationInternal = {
  id: string;
  type: 'low_stock';
  severity: 'warning';
  title: string;
  body: string;
  createdAt: Date;
  productId: string;
  stock: number;
  minimumStock: number;
  shortage: number;
  sourceUpdatedAt: Date;
};

type OverduePurchaseNotificationInternal = {
  id: string;
  type: 'overdue_purchase_payment_order';
  severity: 'warning';
  title: string;
  body: string;
  createdAt: Date;
  purchaseId: string;
  source: 'local' | 'dsi';
  sourceUpdatedAt: Date;
};

type SettingsChangeNotificationInternal = {
  id: string;
  type: 'settings_change';
  severity: 'info';
  title: string;
  body: string;
  createdAt: Date;
  sourceUpdatedAt: Date;
};

type DeveloperMessageNotificationInternal = {
  id: string;
  type: 'developer_message';
  severity: DeveloperMessageSeverity;
  title: string;
  body: string;
  createdAt: Date;
  startsAt: Date;
  expiresAt: Date | null;
  sentBy: string;
  actionLabel: string | null;
  actionPath: string | null;
  businessId: string | null;
  sourceUpdatedAt: Date;
};

type SystemEventNotificationInternal = {
  id: string;
  type: 'system_event';
  severity: SystemNotificationSeverity;
  title: string;
  body: string;
  createdAt: Date;
  actionLabel: string | null;
  actionPath: string | null;
  category: 'cash_register';
  sourceUpdatedAt: Date;
};

type NotificationsInternal = {
  billingFailures: BillingFailureNotificationInternal[];
  lowStock: LowStockNotificationInternal[];
  overduePurchaseOrders: OverduePurchaseNotificationInternal[];
  settingsChanges: SettingsChangeNotificationInternal[];
  developerMessages: DeveloperMessageNotificationInternal[];
  systemEvents: SystemEventNotificationInternal[];
};

function shouldIncludeNotification(
  item: { id: string; sourceUpdatedAt: Date },
  dismissalMap: Map<string, Date>,
) {
  const dismissedSourceUpdatedAt = dismissalMap.get(item.id);

  if (!dismissedSourceUpdatedAt) {
    return true;
  }

  return item.sourceUpdatedAt.getTime() > dismissedSourceUpdatedAt.getTime();
}

export class NotificationsService {
  private async buildNotificationsContext(businessId: string, limit = 20): Promise<NotificationsInternal> {
    const safeLimit = Math.max(1, Math.min(limit, 20));
    const now = new Date();
    const businessObjectId = toObjectId(businessId);

    const overdueBefore = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const [business, pendingSales, lowStockProducts, developerMessages, systemNotifications, oldPurchases, oldDsiPurchases] = await Promise.all([
      Business.findById(businessId),
      Sale.find({
        businessId: businessObjectId,
        billingStatus: 'pending',
      })
        .sort({ createdAt: -1 })
        .limit(safeLimit)
        .select('_id total createdAt updatedAt billingError invoiceType'),
      Product.find({
        businessId: businessObjectId,
        $expr: { $lte: ['$stock', '$minimumStock'] },
      })
        .sort({ stock: 1, updatedAt: -1 })
        .limit(safeLimit)
        .select('_id name stock minimumStock updatedAt'),
      DeveloperMessage.find({
        archivedAt: null,
        startsAt: { $lte: now },
        $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
        $and: [{ $or: [{ businessId: null }, { businessId: businessObjectId }] }],
      })
        .sort({ createdAt: -1 })
        .limit(safeLimit)
        .select('_id businessId title body severity actionLabel actionPath sentBy startsAt expiresAt createdAt'),
      SystemNotification.find({
        businessId: businessObjectId,
      })
        .sort({ createdAt: -1 })
        .limit(safeLimit)
        .select('_id title body severity category actionLabel actionPath createdAt updatedAt'),
      Purchase.find({ businessId: businessObjectId, createdAt: { $lte: overdueBefore } })
        .sort({ createdAt: -1 }).limit(safeLimit * 10).select('_id supplier invoiceNumber purchaseNumber createdAt'),
      Purchase.db.db!.collection('dsi_compras').find({
        businessId: businessObjectId,
        Tipo: 'F',
        Fecha: { $lte: overdueBefore.toISOString() },
        $or: [{ FechaBaja: { $exists: false } }, { FechaBaja: null }, { FechaBaja: '' }],
      }).sort({ Fecha: -1 }).limit(safeLimit * 10).project({ IdMovimiento: 1, Numero: 1, comprobante: 1, Fecha: 1 }).toArray(),
    ]);

    if (!business) {
      throw new AppError('Negocio no encontrado', 404);
    }

    const settingsChanges: SettingsChangeNotificationInternal[] = [];
    const businessUpdatedAt = new Date(business.updatedAt);
    const businessCreatedAt = new Date(business.createdAt);
    if (isMeaningfullyAfter(businessUpdatedAt, businessCreatedAt)) {
      settingsChanges.push({
        id: buildId('settings-business', String(business._id)),
        type: 'settings_change' as const,
        severity: 'info' as const,
        title: 'Configuración del negocio actualizada',
        body: 'Se modificaron datos comerciales o fiscales del espacio de trabajo.',
        createdAt: businessUpdatedAt,
        sourceUpdatedAt: businessUpdatedAt,
      });
    }

    const billingFailures = pendingSales.map((sale) => ({
      id: buildId('sale', String(sale._id)),
      type: 'billing_failure' as const,
      severity: 'critical' as const,
      title: 'Factura pendiente de emisión',
      body: sale.billingError?.trim() || 'No se pudo emitir el comprobante fiscal con ARCA.',
      createdAt: sale.createdAt,
      saleId: String(sale._id),
      total: Number(sale.total ?? 0),
      invoiceType: sale.invoiceType,
      sourceUpdatedAt: sale.updatedAt ?? sale.createdAt,
    }));

    const lowStock = lowStockProducts.map((product) => ({
      id: buildId('product', String(product._id)),
      type: 'low_stock' as const,
      severity: 'warning' as const,
      title: product.name,
      body: `Quedan ${product.stock} unidades. El mínimo configurado es ${product.minimumStock}.`,
      createdAt: product.updatedAt,
      productId: String(product._id),
      stock: product.stock,
      minimumStock: product.minimumStock,
      shortage: Math.max(product.minimumStock - product.stock, 0),
      sourceUpdatedAt: product.updatedAt,
    }));

    const purchaseCandidates = [
      ...oldPurchases.map((purchase) => ({
        id: String(purchase._id), source: 'local' as const, createdAt: new Date(purchase.createdAt),
        supplier: purchase.supplier, document: purchase.invoiceNumber || (purchase.purchaseNumber ? String(purchase.purchaseNumber).padStart(4, '0') : ''),
      })),
      ...oldDsiPurchases.map((purchase) => ({
        id: String(purchase.IdMovimiento), source: 'dsi' as const, createdAt: new Date(purchase.Fecha),
        supplier: 'proveedor', document: String(purchase.comprobante ?? purchase.Numero ?? ''),
      })),
    ];
    const existingOrders = purchaseCandidates.length ? await PaymentOrder.find({
      businessId: businessObjectId,
      $or: purchaseCandidates.map(({ id, source }) => ({ purchaseId: id, source })),
      dsiCancelled: { $ne: true },
    }).select('purchaseId source').lean() : [];
    const purchaseOrders = new Set(existingOrders.map((order) => `${order.source}:${order.purchaseId}`));
    const overduePurchaseOrders = purchaseCandidates
      .filter((purchase) => !purchaseOrders.has(`${purchase.source}:${purchase.id}`))
      .map((purchase) => ({
        id: buildId('purchase-payment-order', `${purchase.source}:${purchase.id}`),
        type: 'overdue_purchase_payment_order' as const,
        severity: 'warning' as const,
        title: 'Compra sin orden de pago',
        body: `La compra ${purchase.document ? `#${purchase.document}` : ''} de ${purchase.supplier} lleva más de una semana sin orden de pago.`,
        createdAt: purchase.createdAt,
        purchaseId: purchase.id,
        source: purchase.source,
        sourceUpdatedAt: purchase.createdAt,
      }));

    const developerNotes = developerMessages.map((message) => ({
      id: String(message._id),
      type: 'developer_message' as const,
      severity: message.severity,
      title: message.title,
      body: message.body,
      createdAt: message.createdAt,
      startsAt: message.startsAt,
      expiresAt: message.expiresAt ?? null,
      sentBy: message.sentBy?.trim() || 'Equipo de desarrollo',
      actionLabel: message.actionLabel ?? null,
      actionPath: message.actionPath ?? null,
      businessId: message.businessId ? String(message.businessId) : null,
      sourceUpdatedAt: message.createdAt,
    }));

    const systemEvents = systemNotifications.map((notification) => ({
      id: buildId('system', String(notification._id)),
      type: 'system_event' as const,
      severity: notification.severity,
      title: notification.title,
      body: notification.body,
      createdAt: notification.createdAt,
      actionLabel: notification.actionLabel ?? null,
      actionPath: notification.actionPath ?? null,
      category: notification.category,
      sourceUpdatedAt: notification.updatedAt ?? notification.createdAt,
    }));

    return {
      billingFailures,
      lowStock,
      overduePurchaseOrders,
      settingsChanges,
      developerMessages: developerNotes,
      systemEvents,
    };
  }

  async getNotifications(businessId: string, userId: string, limit = 5) {
    const safeLimit = Math.max(1, Math.min(limit, 20));
    const internal = await this.buildNotificationsContext(businessId, 20);
    const allIds = [
      ...internal.billingFailures.map((item) => item.id),
      ...internal.lowStock.map((item) => item.id),
      ...internal.overduePurchaseOrders.map((item) => item.id),
      ...internal.settingsChanges.map((item) => item.id),
      ...internal.developerMessages.map((item) => item.id),
      ...internal.systemEvents.map((item) => item.id),
    ];
    const dismissals = allIds.length
      ? await NotificationDismissal.find({
          businessId: toObjectId(businessId),
          userId: toObjectId(userId),
          notificationId: { $in: allIds },
        }).select('notificationId sourceUpdatedAt')
      : [];
    const dismissalMap = new Map(
      dismissals.map((dismissal) => [dismissal.notificationId, new Date(dismissal.sourceUpdatedAt)]),
    );

    const billingFailures = internal.billingFailures
      .filter((item) => shouldIncludeNotification(item, dismissalMap))
      .slice(0, safeLimit)
      .map(({ sourceUpdatedAt: _sourceUpdatedAt, ...item }) => item);

    const lowStock = internal.lowStock
      .filter((item) => shouldIncludeNotification(item, dismissalMap))
      .slice(0, safeLimit)
      .map(({ sourceUpdatedAt: _sourceUpdatedAt, ...item }) => item);

    const overduePurchaseOrders = internal.overduePurchaseOrders
      .filter((item) => shouldIncludeNotification(item, dismissalMap))
      .slice(0, safeLimit)
      .map(({ sourceUpdatedAt: _sourceUpdatedAt, ...item }) => item);

    const settingsChanges = internal.settingsChanges
      .filter((item) => shouldIncludeNotification(item, dismissalMap))
      .slice(0, safeLimit)
      .map(({ sourceUpdatedAt: _sourceUpdatedAt, ...item }) => item);

    const developerNotes = internal.developerMessages
      .filter((item) => shouldIncludeNotification(item, dismissalMap))
      .slice(0, safeLimit)
      .map(({ sourceUpdatedAt: _sourceUpdatedAt, ...item }) => item);

    const systemEvents = internal.systemEvents
      .filter((item) => shouldIncludeNotification(item, dismissalMap))
      .slice(0, safeLimit)
      .map(({ sourceUpdatedAt: _sourceUpdatedAt, ...item }) => item);

    return {
      generatedAt: new Date(),
      summary: {
        total:
          billingFailures.length +
          lowStock.length +
          overduePurchaseOrders.length +
          settingsChanges.length +
          developerNotes.length +
          systemEvents.length,
        billingFailures: billingFailures.length,
        lowStockProducts: lowStock.length,
        overduePurchaseOrders: overduePurchaseOrders.length,
        settingsChanges: settingsChanges.length,
        developerMessages: developerNotes.length,
        systemEvents: systemEvents.length,
      },
      sections: {
        billingFailures,
        lowStock,
        overduePurchaseOrders,
        settingsChanges,
        developerMessages: developerNotes,
        systemEvents,
      },
    };
  }

  async dismissNotification(businessId: string, userId: string, notificationId: string) {
    const now = new Date();
    let sourceUpdatedAt: Date | null = null;

    if (notificationId.startsWith('sale:')) {
      const saleId = notificationId.slice('sale:'.length);
      const sale = await Sale.findOne({
        _id: saleId,
        businessId: toObjectId(businessId),
        billingStatus: 'pending',
      }).select('updatedAt createdAt');
      sourceUpdatedAt = sale?.updatedAt ?? sale?.createdAt ?? null;
    } else if (notificationId.startsWith('product:')) {
      const productId = notificationId.slice('product:'.length);
      const product = await Product.findOne({
        _id: productId,
        businessId: toObjectId(businessId),
        $expr: { $lte: ['$stock', '$minimumStock'] },
      }).select('updatedAt');
      sourceUpdatedAt = product?.updatedAt ?? null;
    } else if (notificationId.startsWith('purchase-payment-order:')) {
      const [, source, purchaseId] = notificationId.split(':');
      const hasOrder = await PaymentOrder.exists({ businessId: toObjectId(businessId), source, purchaseId, dsiCancelled: { $ne: true } });
      if (!hasOrder) {
        if (source === 'local') {
          const purchase = await Purchase.findOne({ _id: purchaseId, businessId: toObjectId(businessId), createdAt: { $lte: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000) } }).select('createdAt');
          sourceUpdatedAt = purchase?.createdAt ?? null;
        } else if (source === 'dsi') {
          const purchase = await Purchase.db.db!.collection('dsi_compras').findOne({ businessId: toObjectId(businessId), Tipo: 'F', IdMovimiento: Number(purchaseId) }, { projection: { Fecha: 1 } });
          const date = purchase?.Fecha ? new Date(purchase.Fecha) : null;
          if (date && date <= new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)) sourceUpdatedAt = date;
        }
      }
    } else if (notificationId === buildId('settings-business', businessId)) {
      const business = await Business.findById(businessId).select('createdAt updatedAt');
      if (business && isMeaningfullyAfter(new Date(business.updatedAt), new Date(business.createdAt))) {
        sourceUpdatedAt = new Date(business.updatedAt);
      }
    } else if (notificationId.startsWith('system:')) {
      const systemNotificationId = notificationId.slice('system:'.length);
      const systemNotification = await SystemNotification.findOne({
        _id: systemNotificationId,
        businessId: toObjectId(businessId),
      }).select('updatedAt createdAt');
      sourceUpdatedAt = systemNotification?.updatedAt ?? systemNotification?.createdAt ?? null;
    } else {
      const message = await DeveloperMessage.findOne({
        _id: notificationId,
        archivedAt: null,
        startsAt: { $lte: now },
        $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
        $and: [{ $or: [{ businessId: null }, { businessId: toObjectId(businessId) }] }],
      }).select('createdAt');
      sourceUpdatedAt = message?.createdAt ?? null;
    }

    if (!sourceUpdatedAt) {
      return { success: true };
    }

    await NotificationDismissal.findOneAndUpdate(
      {
        userId: toObjectId(userId),
        businessId: toObjectId(businessId),
        notificationId,
      },
      {
        $set: {
          sourceUpdatedAt,
          dismissedAt: now,
        },
      },
      {
        upsert: true,
        new: true,
      },
    );

    return { success: true };
  }

  async createSystemNotification(input: {
    businessId: string;
    title: string;
    body: string;
    severity?: SystemNotificationSeverity;
    category?: 'cash_register';
    actionLabel?: string;
    actionPath?: string;
  }) {
    const notification = await SystemNotification.create({
      businessId: toObjectId(input.businessId),
      title: input.title,
      body: input.body,
      severity: input.severity ?? 'info',
      category: input.category ?? 'cash_register',
      actionLabel: input.actionLabel?.trim() || null,
      actionPath: input.actionPath?.trim() || null,
    });

    return notification;
  }

  async createDeveloperMessage(input: {
    title: string;
    body: string;
    severity?: DeveloperMessageSeverity;
    businessId?: string;
    actionLabel?: string;
    actionPath?: string;
    startsAt?: string;
    expiresAt?: string;
    sentBy?: string;
  }) {
    if (input.businessId) {
      const businessExists = await Business.exists({ _id: input.businessId });
      if (!businessExists) {
        throw new AppError('El negocio indicado para el mensaje no existe', 404);
      }
    }

    const startsAt = input.startsAt ? new Date(input.startsAt) : new Date();
    const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;

    if (expiresAt && expiresAt <= startsAt) {
      throw new AppError('expiresAt debe ser posterior a startsAt', 400);
    }

    const created = await DeveloperMessage.create({
      businessId: input.businessId ? toObjectId(input.businessId) : null,
      title: input.title.trim(),
      body: input.body.trim(),
      severity: input.severity ?? 'info',
      actionLabel: input.actionLabel?.trim() || undefined,
      actionPath: input.actionPath?.trim() || undefined,
      sentBy: input.sentBy?.trim() || 'Equipo de desarrollo',
      startsAt,
      expiresAt,
    });

    return {
      id: String(created._id),
      businessId: created.businessId ? String(created.businessId) : null,
      title: created.title,
      body: created.body,
      severity: created.severity,
      actionLabel: created.actionLabel ?? null,
      actionPath: created.actionPath ?? null,
      sentBy: created.sentBy ?? 'Equipo de desarrollo',
      startsAt: created.startsAt,
      expiresAt: created.expiresAt ?? null,
      createdAt: created.createdAt,
    };
  }
}

export const notificationsService = new NotificationsService();
