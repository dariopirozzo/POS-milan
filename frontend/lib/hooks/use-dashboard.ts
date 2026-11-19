"use client";

import { useQuery } from "@tanstack/react-query";

import { getAnalytics, type AnalyticsResponse } from "@/lib/api";

export function useDashboardAnalytics() {
  return useQuery<AnalyticsResponse>({
    queryKey: ["analytics", "dashboard"],
    queryFn: () => getAnalytics(),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}
