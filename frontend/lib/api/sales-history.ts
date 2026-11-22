import { apiRequest } from "./client";
import type { SaleSummary } from "./types";

type HistoricalReference = {
  number: string;
  document: string;
  cae: string | null;
  caeDueDate: string | null;
  paymentLabel: string;
};

type HistoryRowBase = Pick<SaleSummary, "id" | "createdAt" | "status" | "ticketNumber" | "total" | "itemCount" | "billingStatus" | "paymentBreakdown">;

export type HistoricalSale = HistoryRowBase & {
  historical: HistoricalReference;
  customer: { name: string } | null;
  soldBy: { name: string } | null;
  paymentMethod: null;
};

export type SalesHistoryRow = (SaleSummary & { historical?: undefined }) | HistoricalSale;

export type HistoricalSaleDetail = HistoricalSale & {
  items: { id: number; name: string; barcode: string; quantity: number; unitNet: number; net: number; vat: number; internalTax: number }[];
  allocations: { id: number; type: string; amount: number; number: string; methods: string[]; cancelled: boolean }[];
};

export function getSalesHistory(from: string, to: string, page: number, signal?: AbortSignal) {
  return apiRequest<{ items: SalesHistoryRow[]; total: number }>(
    "/sales/history?" + new URLSearchParams({ from, to, page: String(page) }), { signal },
  );
}

export function getHistoricalSale(id: string, signal?: AbortSignal) {
  return apiRequest<HistoricalSaleDetail>("/sales/history/" + id.replace(/^historico-/, ""), { signal });
}
