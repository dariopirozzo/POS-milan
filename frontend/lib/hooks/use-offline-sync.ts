"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { createSale } from "@/lib/api/sales";
import {
  getPendingQueuedSalesCount,
  getQueuedSales,
  markQueuedSaleSyncAttempt,
  removeQueuedSale,
} from "@/lib/offline/sales-queue";

function toErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Error de sincronización";
}

export function useOfflineQueueStatus() {
  return useQuery({
    queryKey: ["offline-sales-queue"],
    queryFn: () => ({
      pendingCount: getPendingQueuedSalesCount(),
      items: getQueuedSales().filter((entry) => !entry.syncedAt),
      online: typeof navigator !== "undefined" ? navigator.onLine : true,
    }),
    refetchInterval: 5000,
  });
}

export function useSyncOfflineSales() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async () => {
      const pending = getQueuedSales().filter((entry) => !entry.syncedAt);
      const result = {
        pushed: 0,
        failed: 0,
      };

      for (const item of pending) {
        try {
          await createSale(item.payload);
          markQueuedSaleSyncAttempt(item.id, null);
          removeQueuedSale(item.id);
          result.pushed += 1;
        } catch (error) {
          markQueuedSaleSyncAttempt(item.id, toErrorMessage(error));
          result.failed += 1;
        }
      }

      return result;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["offline-sales-queue"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["analytics"] });
      queryClient.invalidateQueries({ queryKey: ["cash-register"] });
      queryClient.invalidateQueries({ queryKey: ["sales"] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      queryClient.invalidateQueries({ queryKey: ["customers"] });
    },
  });
}
