"use client";

import { useQuery } from "@tanstack/react-query";

import {
  getCashRegisterOverview,
  getDashboardMonth,
  getDashboardLowStockCount,
  getDashboardRankings,
  getDashboardSalesByDay,
  getDashboardToday,
} from "@/lib/api";

const queryOptions = { staleTime: 30_000, refetchInterval: 60_000 };

export function useDashboardAnalytics() {
  const today = useQuery({ queryKey: ["analytics", "today"], queryFn: getDashboardToday, ...queryOptions });
  const month = useQuery({ queryKey: ["analytics", "month"], queryFn: getDashboardMonth, ...queryOptions });
  const salesByDay = useQuery({ queryKey: ["analytics", "sales-by-day"], queryFn: getDashboardSalesByDay, ...queryOptions });
  const lowStock = useQuery({ queryKey: ["products", "low-stock-count"], queryFn: getDashboardLowStockCount, ...queryOptions });
  const cashRegister = useQuery({ queryKey: ["cash-register", "overview"], queryFn: getCashRegisterOverview, ...queryOptions });
  const rankings = useQuery({
    queryKey: ["analytics", "dashboard-rankings"],
    queryFn: getDashboardRankings,
    staleTime: 0,
    refetchInterval: query => {
      const data = query.state.data;
      return data?.status === "pending" || (data?.status === "ready" && data.refreshing) ? 3_000 : 60_000;
    },
  });

  return { today, month, salesByDay, lowStock, cashRegister, rankings };
}
