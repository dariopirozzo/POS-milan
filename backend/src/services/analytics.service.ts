import { Types, type PipelineStage } from 'mongoose';
import { Product } from '../models/Product';
import { Sale } from '../models/Sale';
import { SaleItem } from '../models/SaleItem';
import { salesHistoryRange } from './sales-history.service';
import { productRepository } from '../repositories/product.repository';

function toObjectId(id: string) {
  return new Types.ObjectId(id);
}

function round(value: number, decimals = 2) {
  return Number(value.toFixed(decimals));
}

function startOfDay(date = new Date()) {
  const value = new Date(date);
  value.setHours(0, 0, 0, 0);
  return value;
}

function endOfDay(date = new Date()) {
  const value = new Date(date);
  value.setHours(23, 59, 59, 999);
  return value;
}

function startOfMonth(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), 1, 0, 0, 0, 0);
}

function endOfMonth(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0, 23, 59, 59, 999);
}

const completedSaleStatusMatch = [{ status: 'completed' }, { status: { $exists: false } }];
const completedJoinedSaleStatusMatch = [
  { 'sale.status': 'completed', 'sale.Tipo': { $ne: 'C' } },
  { 'sale.status': { $exists: false } },
];

const completedRankedSaleStatusMatch = [
  { status: 'completed', Tipo: { $ne: 'C' } },
  { status: { $exists: false }, Tipo: { $ne: 'C' } },
];

// Filter sales by business and period before joining through the saleId index.
function joinSaleItems() {
  return [
    { $lookup: { from: 'saleitems', localField: '_id', foreignField: 'saleId', as: 'items' } },
    { $unwind: '$items' },
  ];
}

function rankSoldProducts(businessId: string) {
  return [
    { $match: { businessId: toObjectId(businessId), $or: completedRankedSaleStatusMatch } },
    ...joinSaleItems(),
    {
      $group: {
        _id: '$items.productId',
        quantitySold: { $sum: '$items.quantity' },
        totalRevenue: { $sum: { $multiply: ['$items.quantity', '$items.price'] } },
      },
    },
    {
      $lookup: {
        from: 'products',
        localField: '_id',
        foreignField: '_id',
        as: 'product',
      },
    },
    { $unwind: '$product' },
  ];
}

function topProductStages(limit: number): PipelineStage.FacetPipelineStage[] {
  return [
    {
      $project: {
        _id: 0,
        productId: '$_id',
        name: '$product.name',
        category: '$product.category',
        quantitySold: 1,
        totalRevenue: 1,
      },
    },
    // Orden determinístico para evitar cambios de "más vendido" cuando hay empates.
    { $sort: { quantitySold: -1, totalRevenue: -1, name: 1, productId: 1 } },
    { $limit: limit },
  ];
}

function profitProductStages(limit: number): PipelineStage.FacetPipelineStage[] {
  return [
    {
      $addFields: {
        estimatedProfit: {
          $subtract: ['$totalRevenue', { $multiply: ['$product.cost', '$quantitySold'] }],
        },
        averageSalePrice: {
          $cond: [
            { $gt: ['$quantitySold', 0] },
            { $divide: ['$totalRevenue', '$quantitySold'] },
            0,
          ],
        },
      },
    },
    {
      $addFields: {
        marginPerUnit: { $subtract: ['$averageSalePrice', '$product.cost'] },
        marginPercentage: {
          $cond: [
            { $gt: ['$averageSalePrice', 0] },
            {
              $multiply: [
                { $divide: [{ $subtract: ['$averageSalePrice', '$product.cost'] }, '$averageSalePrice'] },
                100,
              ],
            },
            0,
          ],
        },
      },
    },
    {
      $project: {
        _id: 0,
        productId: '$_id',
        name: '$product.name',
        quantitySold: 1,
        totalRevenue: 1,
        cost: '$product.cost',
        averageSalePrice: 1,
        marginPerUnit: 1,
        marginPercentage: 1,
        estimatedProfit: 1,
      },
    },
    { $sort: { estimatedProfit: -1 } },
    { $limit: limit },
  ];
}

type ProductRankings = {
  top: Record<string, unknown>[];
  profit: Record<string, unknown>[];
};

type DashboardRankingsCache = {
  _id: Types.ObjectId;
  rankings?: ProductRankings;
  updatedAt?: Date;
  refreshStartedAt?: Date;
  errorAt?: Date;
};

const DASHBOARD_RANKINGS_TTL_MS = 5 * 60_000;
const DASHBOARD_RANKINGS_LEASE_MS = 10 * 60_000;

export class AnalyticsService {
  private readonly pendingRankings = new Map<string, Promise<ProductRankings>>();

  async getLowStockCount(businessId: string) {
    const count = await Product.countDocuments({
      businessId: toObjectId(businessId),
      $expr: { $lte: [{ $ifNull: ['$stock', 0] }, { $ifNull: ['$minimumStock', 0] }] },
    });
    return { count };
  }

  async getDashboardRankings(businessId: string) {
    const collection = Sale.db.db!.collection<DashboardRankingsCache>('dashboardrankings');
    const id = toObjectId(businessId);
    const now = new Date();
    const cached = await collection.findOne({ _id: id });
    const stale = !cached?.updatedAt || now.getTime() - cached.updatedAt.getTime() >= DASHBOARD_RANKINGS_TTL_MS;
    const retryAllowed = !cached?.errorAt || now.getTime() - cached.errorAt.getTime() >= DASHBOARD_RANKINGS_TTL_MS;
    const leaseActive = cached?.refreshStartedAt
      && now.getTime() - cached.refreshStartedAt.getTime() < DASHBOARD_RANKINGS_LEASE_MS;

    if (stale && retryAllowed && !leaseActive) {
      try {
        const lease = await collection.updateOne(
          { _id: id, $and: [
            { $or: [
              { refreshStartedAt: { $exists: false } },
              { refreshStartedAt: { $lt: new Date(now.getTime() - DASHBOARD_RANKINGS_LEASE_MS) } },
            ] },
            { $or: [
              { updatedAt: { $exists: false } },
              { updatedAt: { $lte: new Date(now.getTime() - DASHBOARD_RANKINGS_TTL_MS) } },
            ] },
            { $or: [
              { errorAt: { $exists: false } },
              { errorAt: { $lte: new Date(now.getTime() - DASHBOARD_RANKINGS_TTL_MS) } },
            ] },
          ] },
          { $set: { refreshStartedAt: now }, $unset: { errorAt: '' } },
          { upsert: true }
        );
        if (lease.modifiedCount || lease.upsertedCount) {
          void this.refreshDashboardRankings(businessId, now).catch(error => {
            console.error('Error al actualizar los rankings del panel:', error);
          });
        }
      } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 11000)) throw error;
      }
    }

    if (cached?.rankings && cached.updatedAt) {
      return {
        status: 'ready' as const,
        refreshing: stale && retryAllowed,
        refreshError: stale && !retryAllowed,
        updatedAt: cached.updatedAt,
        ...cached.rankings,
      };
    }
    return { status: stale && !retryAllowed ? 'error' as const : 'pending' as const };
  }

  private async refreshDashboardRankings(businessId: string, startedAt: Date) {
    const collection = Sale.db.db!.collection<DashboardRankingsCache>('dashboardrankings');
    const filter = { _id: toObjectId(businessId), refreshStartedAt: startedAt };
    try {
      const rankings = await this.getProductRankings(businessId, 5);
      await collection.updateOne(filter, {
        $set: { rankings, updatedAt: new Date() },
        $unset: { refreshStartedAt: '', errorAt: '' },
      });
    } catch (error) {
      await collection.updateOne(filter, {
        $set: { errorAt: new Date() },
        $unset: { refreshStartedAt: '' },
      });
      throw error;
    }
  }

  private getProductRankings(businessId: string, limit: number) {
    const key = `${businessId}:${limit}`;
    const pending = this.pendingRankings.get(key);
    if (pending) return pending;

    // The dashboard requests both rankings together. Share their scan of sales.
    const request = Sale.aggregate<ProductRankings>([
      ...rankSoldProducts(businessId),
      { $facet: { top: topProductStages(limit), profit: profitProductStages(limit) } },
    ]).exec()
      .then(([result]) => result)
      .finally(() => this.pendingRankings.delete(key));

    this.pendingRankings.set(key, request);
    return request;
  }

  async getSalesInsightsByRange(businessId: string, fromDate: string, toDate: string) {
    const { start, end } = salesHistoryRange(fromDate, toDate);
    const businessObjectId = toObjectId(businessId);
    const historical = { businessId: businessObjectId, source: 'dsi', FechaBaja: null, Fecha: { $gte: fromDate, $lte: toDate } };

    const [salesSummary, topProductRows] = await Promise.all([
      Sale.aggregate([
        { $match: { businessId: businessObjectId, source: { $ne: 'dsi' }, $or: completedSaleStatusMatch, createdAt: { $gte: start, $lte: end } } },
        { $project: { revenue: '$total', count: { $literal: 1 } } },
        { $unionWith: { coll: 'sales', pipeline: [
          { $match: historical },
          { $project: { revenue: { $multiply: ['$Signo', '$ImpTotal'] }, count: { $cond: [{ $eq: ['$Tipo', 'F'] }, 1, 0] } } },
        ] } },
        { $group: { _id: null, totalSales: { $sum: '$revenue' }, salesCount: { $sum: '$count' } } },
      ]),
      Sale.aggregate([
        { $match: { businessId: businessObjectId, source: { $ne: 'dsi' }, $or: completedSaleStatusMatch, createdAt: { $gte: start, $lte: end } } },
        { $lookup: { from: 'saleitems', localField: '_id', foreignField: 'saleId', as: 'lines' } },
        { $unwind: '$lines' },
        { $group: {
          _id: '$lines.productId', quantity: { $sum: '$lines.quantity' },
          revenue: { $sum: { $multiply: ['$lines.quantity', '$lines.price'] } }, name: { $last: '$lines.productName' },
        } },
        { $lookup: { from: 'products', localField: '_id', foreignField: '_id', as: 'product' } },
        { $project: { code: { $cond: [{ $gt: [{ $ifNull: [{ $first: '$product.barcode' }, ''] }, ''] }, { $first: '$product.barcode' }, { $toString: '$_id' }] }, quantity: 1, revenue: 1,
          name: { $ifNull: [{ $first: '$product.name' }, '$name'] } } },
        { $unionWith: { coll: 'sales', pipeline: [
          { $match: { ...historical, Tipo: 'F', detalle: { $exists: true } } },
          { $unwind: '$detalle' },
          { $group: {
            _id: '$detalle.CodArticulo', quantity: { $sum: '$detalle.Cantidad' },
            revenue: { $sum: { $multiply: ['$detalle.ImpNeto', { $add: [1, { $divide: [{ $ifNull: ['$detalle.PorIva', 0] }, 100] }] }] } },
            name: { $max: '$detalle.Descripcion' },
          } },
          { $project: { code: '$_id', quantity: 1, revenue: 1, name: 1 } },
        ] } },
        { $unionWith: { coll: 'sales', pipeline: [
          { $match: { ...historical, Tipo: 'F', detalle: { $exists: false } } },
          { $lookup: { from: 'saleitems', localField: '_id', foreignField: 'saleId', as: 'lines' } },
          { $unwind: '$lines' },
          { $group: {
            _id: '$lines.productCode', quantity: { $sum: '$lines.quantity' },
            revenue: { $sum: { $multiply: ['$lines.net', { $add: [1, { $divide: [{ $ifNull: ['$lines.vatTreatment', 0] }, 100] }] }] } },
            name: { $max: '$lines.historicalDescription' },
          } },
          { $project: { code: '$_id', quantity: 1, revenue: 1, name: 1 } },
        ] } },
        { $group: { _id: '$code', quantitySold: { $sum: '$quantity' }, totalRevenue: { $sum: '$revenue' }, name: { $max: '$name' } } },
        { $sort: { quantitySold: -1, totalRevenue: -1, _id: 1 } },
        { $limit: 1 },
      ]),
    ]);

    const top = topProductRows[0];
    const archived = top && !top.name
      ? await Sale.db.db!.collection('products').findOne({ businessId: businessObjectId, dsiId: Number(top._id) }, { projection: { name: 1 } })
      : null;
    return {
      from: fromDate,
      to: toDate,
      salesCount: Number(salesSummary[0]?.salesCount ?? 0),
      totalSales: round(Number(salesSummary[0]?.totalSales ?? 0)),
      topProduct: top ? {
        productId: String(top._id), name: top.name || archived?.name || String(top._id),
        quantitySold: Number(top.quantitySold), totalRevenue: round(Number(top.totalRevenue)),
      } : null,
    };
  }

  async getSalesByDay(businessId: string, days = 7) {
    const safeDays = Math.max(1, Math.min(days, 60));
    const from = startOfDay();
    from.setDate(from.getDate() - (safeDays - 1));
    const to = endOfDay();

    const raw = await Sale.aggregate([
      {
        $match: {
          businessId: toObjectId(businessId),
          $or: completedSaleStatusMatch,
          createdAt: { $gte: from, $lte: to },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: '%Y-%m-%d',
              date: '$createdAt',
            },
          },
          total: { $sum: { $cond: [{ $eq: ['$source', 'dsi'] }, { $multiply: ['$total', '$Signo'] }, '$total'] } },
        },
      },
      { $sort: { _id: 1 } },
    ]);

    const totals = new Map<string, number>();
    for (const entry of raw) {
      totals.set(entry._id as string, round(entry.total as number));
    }

    return Array.from({ length: safeDays }, (_, index) => {
      const day = new Date(from);
      day.setDate(from.getDate() + index);

      const date = day.toISOString().slice(0, 10);

      return {
        date,
        day: day.toLocaleDateString('en-US', { weekday: 'short' }),
        amount: totals.get(date) || 0,
      };
    });
  }

  async getTopProducts(businessId: string, limit = 10) {
    if (limit > 100) {
      return Sale.aggregate([...rankSoldProducts(businessId), ...topProductStages(limit)]);
    }
    return (await this.getProductRankings(businessId, limit)).top;
  }

  async getSalesToday(businessId: string) {
    const from = startOfDay();
    const to = endOfDay();
    const businessObjectId = toObjectId(businessId);

    const [salesSummary, itemSummary] = await Promise.all([
      Sale.aggregate([
        {
          $match: {
            businessId: businessObjectId,
            $or: completedSaleStatusMatch,
            createdAt: { $gte: from, $lte: to },
          },
        },
        {
          $group: {
            _id: null,
            total: { $sum: '$total' },
            count: { $sum: 1 },
          },
        },
      ]),
      Sale.aggregate([
        {
          $match: {
            businessId: businessObjectId,
            $or: completedRankedSaleStatusMatch,
            createdAt: { $gte: from, $lte: to },
          },
        },
        ...joinSaleItems(),
        {
          $group: {
            _id: null,
            itemsSold: { $sum: '$items.quantity' },
          },
        },
      ]),
    ]);

    const summary = salesSummary[0];
    const total = round(summary?.total || 0);
    const count = Number(summary?.count || 0);
    const itemsSold = Number(itemSummary[0]?.itemsSold || 0);

    return {
      date: from.toISOString().slice(0, 10),
      total,
      count,
      itemsSold,
      averageTicket: count > 0 ? round(total / count) : 0,
    };
  }

  async getSalesMonth(businessId: string) {
    const from = startOfMonth();
    const to = endOfMonth();

    const [summary] = await Sale.aggregate([
      {
        $match: {
          businessId: toObjectId(businessId),
          $or: completedSaleStatusMatch,
          createdAt: { $gte: from, $lte: to },
        },
      },
      {
        $group: {
          _id: null,
          total: { $sum: { $cond: [{ $eq: ['$source', 'dsi'] }, { $multiply: ['$total', '$Signo'] }, '$total'] } },
          count: { $sum: 1 },
        },
      },
    ]);

    return {
      month: `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}`,
      total: summary?.total || 0,
      count: summary?.count || 0,
    };
  }

  async getProfitProducts(businessId: string, limit = 10) {
    if (limit > 100) {
      return Sale.aggregate([...rankSoldProducts(businessId), ...profitProductStages(limit)]);
    }
    return (await this.getProductRankings(businessId, limit)).profit;
  }

  async getSalesForecastNextWeek(businessId: string) {
    const now = new Date();
    const since = new Date(now);
    since.setDate(since.getDate() - 56);

    const raw = await Sale.aggregate([
      {
        $match: {
          businessId: toObjectId(businessId),
          $or: completedSaleStatusMatch,
          createdAt: { $gte: since, $lte: now },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: '%Y-%m-%d',
              date: '$createdAt',
            },
          },
          total: { $sum: { $cond: [{ $eq: ['$source', 'dsi'] }, { $multiply: ['$total', '$Signo'] }, '$total'] } },
        },
      },
      { $sort: { _id: 1 } },
    ]);

    const map = new Map<string, number>();
    for (const entry of raw) {
      map.set(entry._id as string, entry.total as number);
    }

    const history: Array<{ date: string; total: number }> = [];
    for (let i = 0; i <= 56; i += 1) {
      const day = new Date(since);
      day.setDate(since.getDate() + i);
      const key = day.toISOString().slice(0, 10);
      history.push({
        date: key,
        total: round(map.get(key) || 0),
      });
    }

    const averageDailySales = history.length
      ? round(history.reduce((acc, item) => acc + item.total, 0) / history.length)
      : 0;

    const forecast: Array<{ date: string; predictedTotal: number }> = [];
    for (let i = 1; i <= 7; i += 1) {
      const day = new Date(now);
      day.setDate(now.getDate() + i);
      forecast.push({
        date: day.toISOString().slice(0, 10),
        predictedTotal: averageDailySales,
      });
    }

    return {
      averageDailySales,
      predictedWeekTotal: round(averageDailySales * 7),
      basedOnDays: history.length,
      forecast,
    };
  }

  async getPriceRecommendations(businessId: string) {
    const demandSince = new Date();
    demandSince.setDate(demandSince.getDate() - 30);

    const demandData = await SaleItem.aggregate([
      {
        $lookup: {
          from: 'sales',
          localField: 'saleId',
          foreignField: '_id',
          as: 'sale',
        },
      },
      { $unwind: '$sale' },
      {
        $match: {
          'sale.businessId': toObjectId(businessId),
          $or: completedJoinedSaleStatusMatch,
          'sale.createdAt': { $gte: demandSince },
        },
      },
      {
        $group: {
          _id: '$productId',
          quantitySold30d: { $sum: '$quantity' },
        },
      },
    ]);

    const demandMap = new Map<string, number>();
    for (const row of demandData) {
      demandMap.set(String(row._id), row.quantitySold30d as number);
    }

    const maxDemand = Math.max(...Array.from(demandMap.values()), 0);
    const highDemandThreshold = Math.max(5, Math.floor(maxDemand * 0.6));

    const products = await Product.find({ businessId: toObjectId(businessId) });

    const recommendations = products
      .map((product) => {
        const demand = demandMap.get(String(product._id)) || 0;
        const margin = product.price - product.cost;
        const marginPercentage = product.price > 0 ? (margin / product.price) * 100 : 0;
        const lowMargin = marginPercentage < 15;
        const highDemand = demand >= highDemandThreshold && demand > 0;

        if (!lowMargin && !highDemand) {
          return null;
        }

        const suggestedIncreasePercent = lowMargin && highDemand ? 12 : lowMargin ? 8 : 5;
        const suggestedPrice = round(product.price * (1 + suggestedIncreasePercent / 100));
        const reasons = [];

        if (lowMargin) reasons.push('LOW_MARGIN');
        if (highDemand) reasons.push('HIGH_DEMAND');

        return {
          productId: String(product._id),
          name: product.name,
          currentPrice: product.price,
          currentCost: product.cost,
          margin: round(margin),
          marginPercentage: round(marginPercentage),
          quantitySoldLast30Days: demand,
          suggestedIncreasePercent,
          suggestedPrice,
          expectedMarginAfter: round(suggestedPrice - product.cost),
          reasons,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) => b.suggestedIncreasePercent - a.suggestedIncreasePercent || b.quantitySoldLast30Days - a.quantitySoldLast30Days)
      .slice(0, 20);

    return {
      recommendations,
      thresholds: {
        lowMarginBelowPercent: 15,
        highDemandAtLeastUnits30d: highDemandThreshold,
      },
    };
  }

  async getBusinessAlerts(businessId: string) {
    const lowStockProducts = await productRepository.findLowStockByBusiness(businessId);

    const now = new Date();
    const last7Start = new Date(now);
    last7Start.setDate(now.getDate() - 7);
    const prev7Start = new Date(now);
    prev7Start.setDate(now.getDate() - 14);

    const fastGrowth = await SaleItem.aggregate([
      {
        $lookup: {
          from: 'sales',
          localField: 'saleId',
          foreignField: '_id',
          as: 'sale',
        },
      },
      { $unwind: '$sale' },
      {
        $match: {
          'sale.businessId': toObjectId(businessId),
          $or: completedJoinedSaleStatusMatch,
          'sale.createdAt': { $gte: prev7Start, $lte: now },
        },
      },
      {
        $group: {
          _id: '$productId',
          qtyLast7: {
            $sum: {
              $cond: [{ $gte: ['$sale.createdAt', last7Start] }, '$quantity', 0],
            },
          },
          qtyPrev7: {
            $sum: {
              $cond: [{ $lt: ['$sale.createdAt', last7Start] }, '$quantity', 0],
            },
          },
        },
      },
      {
        $lookup: {
          from: 'products',
          localField: '_id',
          foreignField: '_id',
          as: 'product',
        },
      },
      { $unwind: '$product' },
      {
        $addFields: {
          growthRate: {
            $cond: [
              { $gt: ['$qtyPrev7', 0] },
              {
                $multiply: [
                  { $divide: [{ $subtract: ['$qtyLast7', '$qtyPrev7'] }, '$qtyPrev7'] },
                  100,
                ],
              },
              {
                $cond: [{ $gt: ['$qtyLast7', 0] }, 100, 0],
              },
            ],
          },
        },
      },
      {
        $match: {
          qtyLast7: { $gte: 5 },
          growthRate: { $gte: 50 },
        },
      },
      {
        $project: {
          _id: 0,
          productId: '$_id',
          name: '$product.name',
          qtyLast7: 1,
          qtyPrev7: 1,
          growthRate: 1,
        },
      },
      { $sort: { growthRate: -1 } },
      { $limit: 10 },
    ]);

    const lowMarginProducts = await Product.aggregate([
      {
        $match: {
          businessId: toObjectId(businessId),
        },
      },
      {
        $addFields: {
          margin: { $subtract: ['$price', '$cost'] },
          marginPercentage: {
            $cond: [
              { $gt: ['$price', 0] },
              {
                $multiply: [
                  { $divide: [{ $subtract: ['$price', '$cost'] }, '$price'] },
                  100,
                ],
              },
              0,
            ],
          },
        },
      },
      {
        $match: {
          marginPercentage: { $lt: 15 },
        },
      },
      {
        $project: {
          _id: 0,
          productId: '$_id',
          name: 1,
          price: 1,
          cost: 1,
          margin: 1,
          marginPercentage: 1,
        },
      },
      { $sort: { marginPercentage: 1 } },
      { $limit: 20 },
    ]);

    return {
      lowStock: {
        count: lowStockProducts.length,
        products: lowStockProducts.map((product) => ({
          productId: String(product._id),
          name: product.name,
          stock: product.stock,
          minimumStock: product.minimumStock,
        })),
      },
      fastGrowingProducts: {
        count: fastGrowth.length,
        products: fastGrowth,
      },
      lowMarginProducts: {
        count: lowMarginProducts.length,
        products: lowMarginProducts,
      },
    };
  }
}

export const analyticsService = new AnalyticsService();
