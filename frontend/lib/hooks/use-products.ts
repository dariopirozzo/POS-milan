"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  createProduct,
  createProductCategory,
  updateProductCategory,
  deleteProduct,
  getProducts,
  getProductsPage,
  getProductCategories,
  type Product,
  type ProductPageOptions,
  type CreateProductInput,
  updateProduct,
} from "@/lib/api";

export function useProducts() {
  return useQuery<Product[]>({
    queryKey: ["products"],
    queryFn: ({ signal }) => getProducts(signal),
  });
}

export function useProductsPage(options: ProductPageOptions, enabled = true) {
  return useQuery({
    queryKey: ["products", "page", options],
    queryFn: ({ signal }) => getProductsPage(options, signal),
    enabled,
  });
}

export function useCreateProduct() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: CreateProductInput) => createProduct(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["products"] });
    },
  });
}

export function useUpdateProduct() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Partial<CreateProductInput> }) =>
      updateProduct(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["products"] });
    },
  });
}

export function useDeleteProduct() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => deleteProduct(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["products"] });
    },
  });
}

export function useProductCategories() {
  return useQuery({
    queryKey: ["product-categories"],
    queryFn: ({ signal }) => getProductCategories(signal),
  });
}

export function useSaveProductCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name, active }: { id?: string; name: string; active?: boolean }) =>
      id ? updateProductCategory(id, { name, active }) : createProductCategory(name),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["product-categories"] }),
        queryClient.invalidateQueries({ queryKey: ["products"] }),
      ]);
    },
  });
}
