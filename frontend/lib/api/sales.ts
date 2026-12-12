import { apiRequest } from "@/lib/api/client";
import { type CreateSaleInput, type SaleDetail, type SaleDetailItem, type SaleInvoiceSelection, type SaleSummary } from "@/lib/api/types";

export type CreateSaleResponse = {
  sale: SaleDetail;
  items: SaleDetailItem[];
};

export function createSale(payload: CreateSaleInput) {
  return apiRequest<CreateSaleResponse>("/sales", {
    method: "POST",
    body: payload,
    timeoutMs: payload.invoiceLetter ? 45000 : 8000,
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
    timeoutMs: 45000,
  });
}

export function issueSaleFiscalTicket(id: string, selection?: SaleInvoiceSelection) {
  return apiRequest<SaleDetail>(`/sales/${id}/issue-fiscal-ticket`, {
    method: "POST",
    body: selection,
    timeoutMs: 45000,
  });
}

export function issueSaleCreditNote(id: string, reason: string) {
  return apiRequest<SaleDetail>(`/sales/${id}/credit-note`, {
    method: "POST",
    body: { reason },
    timeoutMs: 70000,
  });
}

export function deleteSale(id: string) {
  return apiRequest<void>(`/sales/${id}`, {
    method: "DELETE",
  });
}

export function getSaleForReprint(id: string) {
  return apiRequest<SaleDetail>(`/sales/${id}/reprint`, { method: "POST" });
}
