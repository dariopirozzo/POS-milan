"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  closeCashRegister,
  deleteSupplierPayment,
  deleteCashRegisterClosure,
  getCashRegisterClosureDetail,
  getCashRegisterClosures,
  getCashRegisterMonthlySummary,
  getCashRegisterOverview,
  getCashRegisterSummaryByRange,
  openCashRegister,
  registerSupplierPayment,
  updateSupplierPayment,
  type CashRegisterClosure,
  type CashRegisterOverview,
  type CashRegisterRangeSummary,
  type CloseCashRegisterInput,
  type OpenCashRegisterInput,
  type RegisterSupplierPaymentInput,
  type UpdateSupplierPaymentInput,
} from "@/lib/api";

export function useCashRegisterOverview(enabled = true) {
  return useQuery<CashRegisterOverview>({
    queryKey: ["cash-register", "overview"],
    queryFn: () => getCashRegisterOverview(),
    enabled,
  });
}

export function useCashRegisterClosures(limit = 100) {
  return useQuery<CashRegisterClosure[]>({
    queryKey: ["cash-register", "closures", { limit }],
    queryFn: () => getCashRegisterClosures(limit),
  });
}

export function useCashRegisterSummaryByRange(from: string, to: string, enabled = true) {
  return useQuery<CashRegisterRangeSummary>({
    queryKey: ["cash-register", "summary-range", { from, to }],
    queryFn: () => getCashRegisterSummaryByRange(from, to),
    enabled,
  });
}

export function useCashRegisterMonthlySummary(year: number, month: number, enabled = true) {
  return useQuery<CashRegisterRangeSummary>({
    queryKey: ["cash-register", "summary-month", { year, month }],
    queryFn: () => getCashRegisterMonthlySummary(year, month),
    enabled,
  });
}

export function useCashRegisterClosureDetail(id: string | null) {
  return useQuery<CashRegisterClosure>({
    queryKey: ["cash-register", "closure", id],
    queryFn: () => getCashRegisterClosureDetail(id ?? ""),
    enabled: Boolean(id),
  });
}

export function useOpenCashRegister() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: OpenCashRegisterInput = {}) => openCashRegister(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cash-register"] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
}

export function useCloseCashRegister() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ sessionId, payload }: { sessionId: string; payload: CloseCashRegisterInput }) =>
      closeCashRegister(sessionId, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cash-register"] });
    },
  });
}

export function useRegisterSupplierPayment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ sessionId, payload }: { sessionId: string; payload: RegisterSupplierPaymentInput }) =>
      registerSupplierPayment(sessionId, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cash-register"] });
    },
  });
}

export function useUpdateSupplierPayment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      sessionId,
      paymentId,
      payload,
    }: {
      sessionId: string;
      paymentId: string;
      payload: UpdateSupplierPaymentInput;
    }) => updateSupplierPayment(sessionId, paymentId, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cash-register"] });
    },
  });
}

export function useDeleteSupplierPayment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ sessionId, paymentId }: { sessionId: string; paymentId: string }) =>
      deleteSupplierPayment(sessionId, paymentId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cash-register"] });
    },
  });
}

export function useDeleteCashRegisterClosure() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (closureId: string) => deleteCashRegisterClosure(closureId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cash-register"] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
}
