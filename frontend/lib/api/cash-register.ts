import { apiRequest } from "@/lib/api/client";
import {
  type CashRegisterRangeSummary,
  type CashRegisterClosure,
  type CashRegisterOverview,
  type CloseCashRegisterInput,
  type OpenCashRegisterInput,
  type RegisterSupplierPaymentInput,
  type UpdateSupplierPaymentInput,
} from "@/lib/api/types";

export function getCashRegisterOverview() {
  return apiRequest<CashRegisterOverview>("/cash-register");
}

export function getCashRegisterSummaryByRange(from: string, to: string) {
  return apiRequest<CashRegisterRangeSummary>(`/cash-register/summary-range?from=${from}&to=${to}`);
}

export function getCashRegisterMonthlySummary(year: number, month: number) {
  return apiRequest<CashRegisterRangeSummary>(`/cash-register/summary-month?year=${year}&month=${month}`);
}

export function openCashRegister(payload: OpenCashRegisterInput = {}) {
  return apiRequest<CashRegisterClosure | CashRegisterOverview["currentSession"]>("/cash-register/open", {
    method: "POST",
    body: payload,
  });
}

export function closeCashRegister(sessionId: string, payload: CloseCashRegisterInput) {
  return apiRequest<CashRegisterClosure>(`/cash-register/${sessionId}/close`, {
    method: "POST",
    body: payload,
  });
}

export function registerSupplierPayment(sessionId: string, payload: RegisterSupplierPaymentInput) {
  return apiRequest<CashRegisterOverview["currentSession"]>(`/cash-register/${sessionId}/supplier-payments`, {
    method: "POST",
    body: payload,
  });
}

export function updateSupplierPayment(sessionId: string, paymentId: string, payload: UpdateSupplierPaymentInput) {
  return apiRequest<CashRegisterOverview["currentSession"]>(
    `/cash-register/${sessionId}/supplier-payments/${paymentId}`,
    {
      method: "PUT",
      body: payload,
    },
  );
}

export function deleteSupplierPayment(sessionId: string, paymentId: string) {
  return apiRequest<CashRegisterOverview["currentSession"]>(`/cash-register/${sessionId}/supplier-payments/${paymentId}`, {
    method: "DELETE",
  });
}

export function getCashRegisterClosures(limit = 100) {
  return apiRequest<CashRegisterClosure[]>(`/cash-register/closures?limit=${limit}`);
}

export function getCashRegisterClosureDetail(id: string) {
  return apiRequest<CashRegisterClosure>(`/cash-register/closures/${id}`);
}

export function deleteCashRegisterClosure(id: string) {
  return apiRequest<void>(`/cash-register/closures/${id}`, {
    method: "DELETE",
  });
}
