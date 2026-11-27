import { apiRequest } from "@/lib/api/client";

export type PriceStatus = "known" | "provisional" | "pending";
export type QuantityUnit = "units" | "unconfirmed";

export type PurchaseOrderRow = {
  id: string;
  sheet: number;
  sheetName: string;
  block: string;
  row: number;
  cell: string;
  code: string;
  name: string;
  price: number | null;
  priceStatus: PriceStatus;
  pricingNote?: string;
  offerPrice?: number | null;
  unitsPerPack?: number | null;
  notice?: string;
  references: { label: string; value: number }[];
  unit: QuantityUnit;
  quantity: number | null;
  unexpected?: string;
};

export type PurchaseOrderHeaderField = {
  id: string;
  label: string;
  value: string;
  maxLength: number;
};

export type PurchaseOrder = {
  id: string;
  fileName: string;
  template: { id: string; version: number; label: string };
  list: { label?: string; validity?: string };
  baseline: "undecided" | "keep" | "empty";
  preloadedCount: number;
  createdAt: string;
  updatedAt: string;
  sheets: { index: number; name: string; rows: number }[];
  pendingRules: string[];
  notes: string[];
  headerFields: PurchaseOrderHeaderField[];
  rows: PurchaseOrderRow[];
};

export type PurchaseOrderListItem = {
  id: string;
  fileName: string;
  list: { label?: string; validity?: string };
  templateId: string;
  orderedLines: number;
  preloadedCount: number;
  baseline: PurchaseOrder["baseline"];
  createdAt: string;
  updatedAt: string;
};

const UPLOAD_TIMEOUT_MS = 120_000;

export const getPurchaseOrders = (signal?: AbortSignal) =>
  apiRequest<{ items: PurchaseOrderListItem[] }>("/purchase-orders", { signal });

export const getPurchaseOrder = (id: string, signal?: AbortSignal) =>
  apiRequest<PurchaseOrder>(`/purchase-orders/${id}`, { signal, timeoutMs: UPLOAD_TIMEOUT_MS });

export const createPurchaseOrder = (file: File) =>
  apiRequest<PurchaseOrder>("/purchase-orders", {
    method: "POST",
    body: file,
    headers: { "Content-Type": "application/octet-stream", "X-File-Name": encodeURIComponent(file.name) },
    timeoutMs: UPLOAD_TIMEOUT_MS,
  });

export const deletePurchaseOrder = (id: string) =>
  apiRequest<void>(`/purchase-orders/${id}`, { method: "DELETE" });

export const choosePurchaseOrderBaseline = (id: string, mode: "keep" | "empty") =>
  apiRequest<PurchaseOrder>(`/purchase-orders/${id}/baseline`, { method: "POST", body: { mode }, timeoutMs: UPLOAD_TIMEOUT_MS });

export const savePurchaseOrderQuantities = (id: string, items: { rowId: string; quantity: number }[]) =>
  apiRequest<{ orderedLines: number; updatedAt: string }>(`/purchase-orders/${id}/quantities`, {
    method: "PATCH",
    body: { items },
  });

export const savePurchaseOrderHeader = (id: string, fields: { id: string; value: string }[]) =>
  apiRequest<{ ok: true }>(`/purchase-orders/${id}/header`, { method: "PATCH", body: { fields } });

export const downloadPurchaseOrder = (id: string) =>
  apiRequest<Blob>(`/purchase-orders/${id}/download`, { responseType: "blob", timeoutMs: UPLOAD_TIMEOUT_MS });
