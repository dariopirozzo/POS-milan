import { apiRequest } from "@/lib/api/client";
import type { Product, VatTreatment } from "@/lib/api/types";
import { cacheProductsLocally, getCachedProducts } from "@/lib/offline/sales-queue";

export type CreateProductInput = Omit<Product, "id" | "soldCount">;

export type PriceUpdateRow = {
  productId: string;
  name: string;
  currentPrice: number;
  newPrice: number;
};

export type ApplyPriceUpdateInput = {
  percentage: number;
  products: Pick<PriceUpdateRow, "productId" | "currentPrice">[];
};

type BackendProduct = {
  id?: string;
  _id?: string;
  createdAt?: string;
  updatedAt?: string;
  name?: string;
  barcode?: string | null;
  alternateBarcodes?: string[];
  price?: number;
  cost?: number;
  profitPercentage?: number;
  stock?: number;
  category?: string | null;
  supplier?: string | null;
  supplierId?: string | null;
  minimumStock?: number;
  vatTreatment?: VatTreatment | null;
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
  const price = Number(product.price ?? 0);
  const cost = Number(product.cost ?? 0);
  return {
    id: product.id ?? product._id ?? "",
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
    name: product.name ?? "",
    barcode: product.barcode ?? undefined,
    alternateBarcodes: product.alternateBarcodes,
    price,
    cost,
    profitPercentage: Math.round(product.profitPercentage ?? (cost > 0 ? ((price - cost) / cost) * 100 : 0)),
    stock: Number(product.stock ?? 0),
    category: product.category ?? "SIN RUBRO",
    supplier: product.supplier ?? "",
    supplierId: product.supplierId,
    minimumStock: Number(product.minimumStock ?? 0),
    vatTreatment: product.vatTreatment,
    soldCount: Number(product.soldCount ?? 0),
  };
}

function toBackendProductPayload(payload: Partial<CreateProductInput>) {
  return {
    name: payload.name,
    barcode: payload.barcode?.trim() || undefined,
    alternateBarcodes: payload.alternateBarcodes?.map((code) => code.trim()).filter(Boolean),
    category: payload.category,
    cost: payload.cost,
    profitPercentage: payload.profitPercentage,
    price: payload.price,
    stock: payload.stock,
    supplier: payload.supplier?.trim(),
    supplierId: payload.supplierId,
    minimumStock: payload.minimumStock,
    vatTreatment: payload.vatTreatment,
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
    signal?.throwIfAborted();
    const fallback = getCachedProducts();
    if (fallback.length > 0) {
      return fallback.map(mapProduct);
    }

    throw error;
  }
}

export function matchesBarcode(product: Pick<BackendProduct, "barcode" | "alternateBarcodes">, code: string) {
  const normalize = (value: string) => value.trim().replace(/\s+/g, "").toLowerCase();
  return [product.barcode, ...(product.alternateBarcodes ?? [])].some(
    (value) => value && normalize(value) === normalize(code),
  );
}

export function isSaphirusProduct(product: Pick<Product, "supplier" | "name" | "category">) {
  return [product.supplier, product.name, product.category]
    .some((value) => value?.toLocaleLowerCase("es").includes("saphirus"));
}

export async function getProductByBarcode(barcode: string, signal?: AbortSignal) {
  const normalized = barcode.trim().replace(/\s+/g, "");
  const response = await apiRequest<ProductListResponse>(
    `/products?limit=10&search=${encodeURIComponent(normalized)}`,
    { signal },
  );
  const items = Array.isArray(response) ? response : response.items ?? [];
  const match = items.find(
    (product) => matchesBarcode(product, normalized),
  );
  return match ? mapProduct(match) : null;
}

export async function generateProductBarcode() {
  const { barcode } = await apiRequest<{ barcode: string }>("/products/generate-barcode", { method: "POST" });
  return barcode;
}

export async function createProduct(payload: CreateProductInput) {
  const response = await apiRequest<BackendProduct>("/products", {
    method: "POST",
    body: {
      ...toBackendProductPayload(payload),
      vatTreatment: payload.vatTreatment ?? 21,
    },
  });

  return mapProduct(response);
}

export async function updateProduct(id: string, payload: Partial<CreateProductInput>) {
  const response = await apiRequest<BackendProduct>(`/products/${id}`, {
    method: "PUT",
    body: toBackendProductPayload(payload),
  });

  return mapProduct(response);
}

export function previewProductPriceUpdate(payload: { productIds: string[]; percentage: number }) {
  return apiRequest<PriceUpdateRow[]>("/products/price-updates/preview", { method: "POST", body: payload });
}

export function applyProductPriceUpdate(payload: ApplyPriceUpdateInput) {
  return apiRequest<{ updatedCount: number }>("/products/price-updates/apply", { method: "POST", body: payload });
}

export function deleteProduct(id: string) {
  return apiRequest<void>(`/products/${id}`, {
    method: "DELETE",
  });
}

export type ProductCategory = {
  _id: string;
  dsiId?: number;
  code?: string;
  name: string;
  active: boolean;
};

export function getProductCategories(signal?: AbortSignal) {
  return apiRequest<ProductCategory[]>("/products/categories", { signal });
}

export function createProductCategory(name: string) {
  return apiRequest<ProductCategory>("/products/categories", {
    method: "POST", body: { name },
  });
}

export function updateProductCategory(id: string, payload: { name?: string; active?: boolean }) {
  return apiRequest<ProductCategory>(`/products/categories/${id}`, {
    method: "PUT", body: payload,
  });
}
