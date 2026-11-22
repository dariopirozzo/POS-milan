"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  createCustomer,
  deactivateCustomer,
  getCustomers,
  updateCustomer,
  type CreateCustomerInput,
  type Customer,
} from "@/lib/api";
import type { UpdateCustomerInput } from "@/lib/api/customers";

export function useCustomers(search = "", includeArchived = false) {
  return useQuery<Customer[]>({
    queryKey: ["customers", { search, includeArchived }],
    queryFn: ({ signal }) => getCustomers(search, signal, includeArchived),
  });
}

export function useCreateCustomer() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: CreateCustomerInput) => createCustomer(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customers"] });
    },
  });
}

export function useUpdateCustomer() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: UpdateCustomerInput }) =>
      updateCustomer(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customers"] });
    },
  });
}

export function useDeactivateCustomer() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: deactivateCustomer,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customers"] });
    },
  });
}
