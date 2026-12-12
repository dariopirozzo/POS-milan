"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  createSale,
  deleteSale,
  getSaleDetail,
  getSales,
  issueSaleFiscalTicket,
  retrySaleBilling,
  type CreateSaleInput,
  type SaleDetail,
  type SaleInvoiceSelection,
  type SaleSummary,
} from "@/lib/api";

export function useCreateSale() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: CreateSaleInput) => createSale(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["analytics"] });
      queryClient.invalidateQueries({ queryKey: ["cash-register"] });
      queryClient.invalidateQueries({ queryKey: ["sales"] });
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
}

export function useSales(limit = 100, enabled = true) {
  return useQuery<SaleSummary[]>({
    queryKey: ["sales", { limit }],
    queryFn: () => getSales(limit), enabled,
  });
}

export function useSaleDetail(id: string | null) {
  return useQuery<SaleDetail>({
    queryKey: ["sales", "detail", id],
    queryFn: () => getSaleDetail(id ?? ""),
    enabled: Boolean(id),
  });
}

export function useRetrySaleBilling() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (saleId: string) => retrySaleBilling(saleId),
    onSuccess: (sale) => {
      queryClient.invalidateQueries({ queryKey: ["sales"] });
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["analytics"] });
      queryClient.invalidateQueries({ queryKey: ["cash-register"] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      if (Array.isArray(sale.items)) queryClient.setQueryData(["sales", "detail", sale.id], sale);
    },
  });
}

export function useDeleteSale() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (saleId: string) => deleteSale(saleId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sales"] });
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["analytics"] });
      queryClient.invalidateQueries({ queryKey: ["cash-register"] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
}

export function useIssueSaleFiscalTicket() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ saleId, selection }: { saleId: string; selection: SaleInvoiceSelection }) =>
      issueSaleFiscalTicket(saleId, selection),
    onSuccess: (sale) => {
      queryClient.invalidateQueries({ queryKey: ["sales"] });
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["analytics"] });
      queryClient.invalidateQueries({ queryKey: ["cash-register"] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      if (Array.isArray(sale.items)) queryClient.setQueryData(["sales", "detail", sale.id], sale);
    },
  });
}
