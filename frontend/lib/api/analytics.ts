import { apiRequest } from "@/lib/api/client";
import { getCashRegisterOverview } from "@/lib/api/cash-register";
import { type AnalyticsResponse, type SalesInsightsRange } from "@/lib/api/types";
import { getProducts } from "@/lib/api/products";

type BackendTopProduct = {
  name?: string;
  quantitySold?: number;
  totalRevenue?: number;
};

type BackendProfitProduct = {
  name?: string;
  marginPercentage?: number;
  estimatedProfit?: number;
};

type BackendSalesSummary = {
  total?: number;
  count?: number;
  itemsSold?: number;
  averageTicket?: number;
};

type BackendSalesByDay = Array<{
  day?: string;
  amount?: number;
}>;

export async function getAnalytics() {
  const [today, month, products, salesByDay, topProducts, profitMargins, cashRegister] =
    await Promise.all([
      apiRequest<BackendSalesSummary>("/analytics/sales-today"),
      apiRequest<BackendSalesSummary>("/analytics/sales-month"),
      getProducts(),
      apiRequest<BackendSalesByDay>("/analytics/sales-by-day?days=7"),
      apiRequest<BackendTopProduct[]>("/analytics/top-products?limit=5"),
      apiRequest<BackendProfitProduct[]>("/analytics/profit-products?limit=5"),
      getCashRegisterOverview(),
    ]);

  const lowStockProducts = products.filter(
    (product) => product.stock <= (product.minimumStock ?? 0),
  ).length;
  return {
    metrics: {
      todaySales: today.total ?? 0,
      monthSales: month.total ?? 0,
      lowStockProducts,
      topSellingProduct: topProducts[0]?.name ?? "Todavía no hay ventas",
      cashPeriodSales: cashRegister.currentSession?.salesTotal ?? 0,
      salesCountToday: today.count ?? 0,
      productsSoldToday: today.itemsSold ?? 0,
      averageTicket: today.averageTicket ?? 0,
      hasOpenCashRegister: Boolean(cashRegister.currentSession),
    },
    salesByDay: salesByDay.map((entry) => ({
      day: entry.day ?? "",
      amount: entry.amount ?? 0,
    })),
    topProducts: topProducts.map((entry) => ({
      product: entry.name ?? "Producto sin nombre",
      amount: entry.quantitySold ?? 0,
    })),
    profitMargins: profitMargins.map((entry) => ({
      product: entry.name ?? "Producto sin nombre",
      amount: entry.marginPercentage ?? 0,
    })),
  } satisfies AnalyticsResponse;
}

export function getSalesInsightsByRange(from: string, to: string) {
  return apiRequest<SalesInsightsRange>(`/analytics/sales-insights-range?from=${from}&to=${to}`);
}
