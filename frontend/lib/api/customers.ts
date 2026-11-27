import { apiRequest } from "@/lib/api/client";
import { type CreateCustomerInput, type Customer } from "@/lib/api/types";

type BackendCustomer = Partial<Customer> & {
  _id?: string;
};

function cleanCustomerPayload(payload: CreateCustomerInput) {
  return {
    name: payload.name.trim(),
    email: payload.email?.trim() || undefined,
    phone: payload.phone?.trim() || undefined,
    documentType: payload.documentType,
    documentNumber: payload.documentNumber?.trim() || undefined,
    conditionIvaReceptorId: payload.conditionIvaReceptorId ?? 5,
    address: payload.address?.trim() || undefined,
    notes: payload.notes?.trim() || undefined,
    profile: payload.profile,
  };
}

export type UpdateCustomerInput = Partial<CreateCustomerInput> & { inactive?: boolean };

function cleanPartialCustomerPayload(payload: UpdateCustomerInput) {
  return {
    ...("inactive" in payload ? { inactive: payload.inactive } : {}),
    ...("name" in payload ? { name: payload.name?.trim() ?? "" } : {}),
    ...("email" in payload ? { email: payload.email?.trim() ?? "" } : {}),
    ...("phone" in payload ? { phone: payload.phone?.trim() ?? "" } : {}),
    ...("documentType" in payload ? { documentType: payload.documentType } : {}),
    ...("documentNumber" in payload ? { documentNumber: payload.documentNumber?.trim() ?? "" } : {}),
    ...("conditionIvaReceptorId" in payload
      ? { conditionIvaReceptorId: payload.conditionIvaReceptorId }
      : {}),
    ...("address" in payload ? { address: payload.address?.trim() ?? "" } : {}),
    ...("profile" in payload ? { profile: payload.profile } : {}),
    ...("notes" in payload ? { notes: payload.notes?.trim() ?? "" } : {}),
  };
}

function mapCustomer(customer: BackendCustomer): Customer {
  return {
    id: customer.id ?? customer._id ?? "",
    name: customer.name ?? "",
    email: customer.email ?? "",
    phone: customer.phone ?? "",
    documentType: customer.documentType ?? null,
    documentNumber: customer.documentNumber ?? "",
    conditionIvaReceptorId: customer.conditionIvaReceptorId ?? 5,
    address: customer.address ?? "",
    notes: customer.notes ?? "",
    profile: customer.profile,
    createdByName: customer.createdByName,
    dsiId: customer.dsiId ?? null,
    dsiArchivedAt: customer.dsiArchivedAt ?? null,
    inactive: customer.inactive ?? Boolean(customer.dsiArchivedAt),
    purchasesCount: Number(customer.purchasesCount ?? 0),
    invoiceACount: Number(customer.invoiceACount ?? 0),
    totalSpent: Number(customer.totalSpent ?? 0),
    outstandingBalance: Number(customer.outstandingBalance ?? 0),
    lastPurchaseAt: customer.lastPurchaseAt ?? null,
    createdAt: customer.createdAt ?? "",
    updatedAt: customer.updatedAt ?? "",
  };
}

export async function getCustomers(search?: string, signal?: AbortSignal, includeArchived = false) {
  const params = new URLSearchParams();

  if (search?.trim()) {
    params.set("search", search.trim());
  }

  if (includeArchived) params.set("includeArchived", "true");
  const query = params.toString();
  const response = await apiRequest<BackendCustomer[]>(`/customers${query ? `?${query}` : ""}`, {
    signal,
  });

  return response.map(mapCustomer);
}

export async function createCustomer(payload: CreateCustomerInput) {
  const response = await apiRequest<BackendCustomer>("/customers", {
    method: "POST",
    body: cleanCustomerPayload(payload),
  });

  return mapCustomer(response);
}

export async function updateCustomer(id: string, payload: UpdateCustomerInput) {
  const response = await apiRequest<BackendCustomer>(`/customers/${id}`, {
    method: "PUT",
    body: cleanPartialCustomerPayload(payload),
  });

  return mapCustomer(response);
}

export function deactivateCustomer(id: string) {
  return apiRequest<void>(`/customers/${id}`, { method: "DELETE" });
}
