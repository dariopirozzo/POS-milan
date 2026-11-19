import { apiRequest } from "@/lib/api/client";
import { type Product } from "@/lib/api/types";
import { cacheProductsLocally, getCachedProducts } from "@/lib/offline/sales-queue";

export type CreateProductInput = Omit<Product, "id" | "soldCount">;

type BackendProduct = {
  id?: string;
  _id?: string;
  name?: string;
  barcode?: string | null;
  price?: number;
  cost?: number;
  stock?: number;
  category?: string | null;
  supplier?: string | null;
  minimumStock?: number;
  soldCount?: number;
};

type ProductListResponse =
  | BackendProduct[]
  | {
      items?: BackendProduct[];
      total?: number;
      page?: number;
      limit?: number;
      totalPages?: number;
    };

const PRODUCTS_PAGE_SIZE = 500;

function mapProduct(product: BackendProduct): Product {
  return {
    id: product.id ?? product._id ?? "",
    name: product.name ?? "",
    barcode: product.barcode ?? undefined,
    price: Number(product.price ?? 0),
    cost: Number(product.cost ?? 0),
    stock: Number(product.stock ?? 0),
    category: product.category ?? "general",
    supplier: product.supplier ?? "",
    minimumStock: Number(product.minimumStock ?? 0),
    soldCount: Number(product.soldCount ?? 0),
  };
}

function toBackendProductPayload(payload: CreateProductInput) {
  return {
    name: payload.name,
    barcode: payload.barcode?.trim() || undefined,
    category: payload.category || undefined,
    cost: payload.cost,
    price: payload.price,
    stock: payload.stock,
    supplier: payload.supplier?.trim() || undefined,
    minimumStock: payload.minimumStock ?? 0,
  };
}

export async function getProducts(signal?: AbortSignal) {
  try {
    const allItems: BackendProduct[] = [];
    let page = 1;
    let totalPages = 1;

    while (page <= totalPages) {
      const response = await apiRequest<ProductListResponse>(
        `/products?page=${page}&limit=${PRODUCTS_PAGE_SIZE}`,
        {
          signal,
        },
      );

      const items = Array.isArray(response) ? response : response.items ?? [];
      allItems.push(...items);

      if (Array.isArray(response)) {
        break;
      }

      totalPages =
        typeof response.totalPages === "number" && response.totalPages > 0
          ? response.totalPages
          : items.length < PRODUCTS_PAGE_SIZE
            ? page
            : page + 1;
      page += 1;
    }

    const mapped = allItems.map(mapProduct);
    cacheProductsLocally(mapped);
    return mapped;
  } catch (error) {
    const fallback = getCachedProducts();
    if (fallback.length > 0) {
      return fallback;
    }

    throw error;
  }
}

export async function getProductByBarcode(barcode: string, signal?: AbortSignal) {
  const normalized = barcode.trim().replace(/\s+/g, "");
  const response = await apiRequest<ProductListResponse>(
    `/products?limit=10&search=${encodeURIComponent(normalized)}`,
    { signal },
  );
  const items = Array.isArray(response) ? response : response.items ?? [];
  const match = items.find(
    (product) => product.barcode?.trim().replace(/\s+/g, "").toLowerCase() === normalized.toLowerCase(),
  );
  return match ? mapProduct(match) : null;
}

export async function createProduct(payload: CreateProductInput) {
  const response = await apiRequest<BackendProduct>("/products", {
    method: "POST",
    body: toBackendProductPayload(payload),
  });

  return mapProduct(response);
}

export async function updateProduct(id: string, payload: Partial<CreateProductInput>) {
  const response = await apiRequest<BackendProduct>(`/products/${id}`, {
    method: "PUT",
    body: {
      name: payload.name,
      barcode: payload.barcode?.trim() || undefined,
      category: payload.category,
      cost: payload.cost,
      price: payload.price,
      stock: payload.stock,
      supplier: payload.supplier?.trim() || undefined,
      minimumStock: payload.minimumStock,
    },
  });

  return mapProduct(response);
}

export function deleteProduct(id: string) {
  return apiRequest<void>(`/products/${id}`, {
    method: "DELETE",
  });
}
