import { apiRequest } from "@/lib/api/client";
import type { PaymentOrder } from "@/components/purchases/payment-order-modal";

export type SupplierInput = {
  name: string;
  email: string;
  phone: string;
  documentNumber: string;
  address: string;
  notes: string;
  inactive: boolean;
};

export type Supplier = SupplierInput & { id: string; dsiId?: number };

export const getSuppliers = (signal?: AbortSignal) =>
  apiRequest<Supplier[]>("/suppliers", { signal });

export const saveSupplier = (input: SupplierInput, id?: string) =>
  apiRequest<Supplier>(id ? `/suppliers/${id}` : "/suppliers", {
    method: id ? "PUT" : "POST",
    body: input,
  });

export type SupplierPurchase = {
  id: string;
  source: "local" | "dsi";
  date: string;
  supplier: string;
  total: number;
  document?: string;
  number?: string;
  cancelled?: boolean;
  kind?: string;
  paymentOrders: PaymentOrder[] | null;
};

export const getSupplierPurchases = (id: string, signal?: AbortSignal) =>
  apiRequest<{ items: SupplierPurchase[] }>(`/suppliers/${id}/purchases`, { signal });
