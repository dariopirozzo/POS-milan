import { apiRequest } from "@/lib/api/client";
import { type SalesInsightsRange } from "@/lib/api/types";

type SalesSummary = {
  total: number;
  count: number;
  itemsSold: number;
  averageTicket: number;
};

type SalesByDay = Array<{ day: string; amount: number }>;

type RankingProduct = {
  name: string;
  quantitySold: number;
};

export type DashboardRankings =
  | { status: "pending" | "error" }
  | {
      status: "ready";
      refreshing: boolean;
      refreshError: boolean;
      updatedAt: string;
      top: RankingProduct[];
    };

export function getDashboardToday() {
  return apiRequest<SalesSummary>("/analytics/sales-today");
}

export function getDashboardMonth() {
  return apiRequest<Pick<SalesSummary, "total" | "count">>("/analytics/sales-month");
}

export function getDashboardSalesByDay() {
  return apiRequest<SalesByDay>("/analytics/sales-by-day?days=7");
}

export function getDashboardRankings() {
  return apiRequest<DashboardRankings>("/analytics/dashboard-rankings");
}

export function getDashboardLowStockCount() {
  return apiRequest<{ count: number }>("/analytics/low-stock-count");
}

export function getSalesInsightsByRange(from: string, to: string) {
  return apiRequest<SalesInsightsRange>(`/analytics/sales-insights-range?from=${from}&to=${to}`);
}
