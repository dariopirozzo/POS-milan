"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";

import { createPurchase, type CreatePurchaseInput } from "@/lib/api";

export function useCreatePurchase() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: CreatePurchaseInput) => createPurchase(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["analytics"] });
    },
  });
}
