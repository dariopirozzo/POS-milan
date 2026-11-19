import { apiRequest } from "@/lib/api/client";
import { type CreateSaleInput, type SaleDetail, type SaleDetailItem, type SaleSummary } from "@/lib/api/types";

export type CreateSaleResponse = {
  sale: SaleDetail;
  items: SaleDetailItem[];
};

export function createSale(payload: CreateSaleInput) {
  return apiRequest<CreateSaleResponse>("/sales", {
    method: "POST",
    body: payload,
    timeoutMs: 8000,
  });
}

export function getSales(limit = 100) {
  return apiRequest<SaleSummary[]>(`/sales?limit=${limit}`);
}

export function getSaleDetail(id: string) {
  return apiRequest<SaleDetail>(`/sales/${id}`);
}

export function retrySaleBilling(id: string) {
  return apiRequest<SaleDetail>(`/sales/${id}/retry-billing`, {
    method: "POST",
  });
}

export function issueSaleFiscalTicket(id: string) {
  return apiRequest<SaleDetail>(`/sales/${id}/issue-fiscal-ticket`, {
    method: "POST",
  });
}

export function deleteSale(id: string) {
  return apiRequest<void>(`/sales/${id}`, {
    method: "DELETE",
  });
}
