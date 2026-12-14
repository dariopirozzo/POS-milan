"use client";

import { useRole } from "@/lib/auth/access";
import { matchesBarcode } from "@/lib/api/products";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Boxes, Filter, PackagePlus, Percent, ScanBarcode, Search, X } from "lucide-react";
import { toast } from "sonner";

import { AppShell } from "@/components/layout/app-shell";
import { ProductForm } from "@/components/products/product-form";
import { PRODUCT_TABLE_PAGE_SIZE, ProductTable } from "@/components/products/product-table";
import { PriceUpdateModal } from "@/components/products/price-update-modal";
import { Button } from "@/components/ui/button";
import { Modal, ModalPanel } from "@/components/ui/modal";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useCreateProduct, useDeleteProduct, useProducts, useUpdateProduct, useProductCategories } from "@/lib/hooks/use-products";
import { type CreateProductInput, type Product } from "@/lib/api";
import { useUsbBarcodeScanner } from "@/lib/hooks/use-usb-barcode-scanner";
import { useStore } from "@/store/useStore";
import { formatCurrency, matchesSearchTokens } from "@/lib/utils";

type ScannerProductModalState =
  | { mode: "create"; barcode: string; product: null }
  | { mode: "edit"; barcode: string; product: Product };

function normalizeBarcode(value: string) {
  return value.trim().replace(/\s+/g, "");
}

function buildScannedProduct(barcode: string): CreateProductInput {
  return {
    name: "",
    barcode,
    price: 0,
    cost: 0,
    profitPercentage: 30,
    stock: 0,
    category: "",
    supplier: "",
    minimumStock: 10,
    vatTreatment: 21,
  };
}

function categoryLabel(category?: string) {
    return category?.trim() || "SIN RUBRO";
  }

export default function ProductsPage() {
  const admin = useRole() === "admin";
  const { data: categories = [] } = useProductCategories();
  const { data: products, isLoading, isError } = useProducts();
  const createProduct = useCreateProduct();
  const updateProduct = useUpdateProduct();
  const deleteProduct = useDeleteProduct();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [priceUpdateOpen, setPriceUpdateOpen] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [stockTab, setStockTab] = useState<"in_stock" | "out_of_stock" | "low_stock">("in_stock");
  const pageData = useMemo(() => {
    if (!products) return undefined;
    const filtered = products.filter((product) => {
      if (stockTab === "in_stock" && product.stock <= 0) return false;
      if (stockTab === "out_of_stock" && product.stock > 0) return false;
      if (stockTab === "low_stock" && !(product.stock > 0 && product.stock < (product.minimumStock ?? 0))) return false;
      const category = categoryLabel(product.category);
      if (categoryFilter !== "all" && category !== categoryFilter) return false;
      return !debouncedSearch || matchesBarcode(product, debouncedSearch) ||
        matchesSearchTokens(debouncedSearch, product.name, product.supplier ?? "", category);
    });
    if (stockTab !== "in_stock") {
      filtered.sort((a, b) => Math.max((b.minimumStock ?? 0) - b.stock, 0) - Math.max((a.minimumStock ?? 0) - a.stock, 0) || a.stock - b.stock);
    }
    const totalPages = Math.ceil(filtered.length / PRODUCT_TABLE_PAGE_SIZE);
    const currentPage = Math.min(page, Math.max(1, totalPages));
    return { items: filtered.slice((currentPage - 1) * PRODUCT_TABLE_PAGE_SIZE, currentPage * PRODUCT_TABLE_PAGE_SIZE), total: filtered.length, page: currentPage, totalPages };
  }, [products, stockTab, categoryFilter, debouncedSearch, page]);
  const pageLoading = isLoading || search.trim() !== debouncedSearch;
  const pendingBarcodeScan = useStore((state) => state.pendingBarcodeScan);
  const queuePendingBarcodeScan = useStore((state) => state.queuePendingBarcodeScan);
  const clearPendingBarcodeScan = useStore((state) => state.clearPendingBarcodeScan);
  const announcedScanIdRef = useRef<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  useUsbBarcodeScanner({
    enabled: !priceUpdateOpen,
    onScan: (rawCode) => {
      const code = normalizeBarcode(rawCode);

      if (!code) {
        return;
      }

      queuePendingBarcodeScan(code);
      toast.message(`Código detectado: ${code}. Buscando producto...`);
    },
  });

  const handleDelete = async (id: string) => {
    try {
      await deleteProduct.mutateAsync(id);
      if (pageData?.items.length === 1 && pageData.page > 1) setPage(pageData.page - 1);
      toast.success("Producto eliminado");
    } catch {
      toast.error("No se pudo eliminar el producto");
    }
  };

  const lowStockProducts = useMemo(
    () =>
      (products ?? [])
        .filter(
          (product) =>
            product.stock <= 0 || product.stock < (product.minimumStock ?? 0),
        )
        .sort((a, b) => {
          const shortageA = Math.max((a.minimumStock ?? 0) - a.stock, 0);
          const shortageB = Math.max((b.minimumStock ?? 0) - b.stock, 0);

          if (shortageA !== shortageB) {
            return shortageB - shortageA;
          }

          return a.stock - b.stock;
        }),
    [products],
  );
  const warningProducts = useMemo(
    () => lowStockProducts.filter((product) => product.stock > 0),
    [lowStockProducts],
  );
  const outOfStockProducts = useMemo(
    () => lowStockProducts.filter((product) => product.stock <= 0),
    [lowStockProducts],
  );
  const stockCapital = useMemo(() => {
    return (products ?? []).reduce((result, product) => {
      if (product.stock <= 0) return result;
      const cost = product.cost * product.stock;
      result.withoutVat += cost;
      if (product.vatTreatment == null) result.missingVat += 1;
      else result.withVat += cost * (1 + (typeof product.vatTreatment === "number" ? product.vatTreatment / 100 : 0));
      return result;
    }, { withoutVat: 0, withVat: 0, missingVat: 0 });
  }, [products]);
  const scannedProduct = useMemo(() => {
    if (!pendingBarcodeScan || !products) {
      return null;
    }

    const scannedCode = normalizeBarcode(pendingBarcodeScan.code);

    return (
      products.find(
        (product) =>
          matchesBarcode(product, scannedCode),
      ) ?? null
    );
  }, [pendingBarcodeScan, products]);

  const scannerModal = useMemo<ScannerProductModalState | null>(() => {
    if (!pendingBarcodeScan || isLoading || !products) {
      return null;
    }

    const barcode = normalizeBarcode(pendingBarcodeScan.code);

    if (!barcode) {
      return null;
    }

    if (scannedProduct) {
      return {
        mode: "edit",
        barcode,
        product: scannedProduct,
      };
    }

    return {
      mode: "create",
      barcode,
      product: null,
    };
  }, [isLoading, pendingBarcodeScan, products, scannedProduct]);

  useEffect(() => {
    if (!pendingBarcodeScan) {
      announcedScanIdRef.current = null;
      return;
    }

    const scannedCode = normalizeBarcode(pendingBarcodeScan.code);

    if (!scannedCode) {
      clearPendingBarcodeScan(pendingBarcodeScan.id);
      return;
    }

    if (!scannerModal || announcedScanIdRef.current === pendingBarcodeScan.id) {
      return;
    }

    announcedScanIdRef.current = pendingBarcodeScan.id;

    if (scannerModal.mode === "edit") {
      toast.success(`Producto encontrado: ${scannerModal.product.name}. Abriendo edición.`);
    } else {
      toast.message(`No existe un producto con el código ${scannedCode}. Abriendo alta rápida.`);
    }
  }, [clearPendingBarcodeScan, pendingBarcodeScan, scannedProduct, scannerModal]);

  const closeScannerModal = () => {
    if (pendingBarcodeScan) {
      clearPendingBarcodeScan(pendingBarcodeScan.id);
    }
    announcedScanIdRef.current = null;
  };

  const categoryOptions = useMemo(() => {
    const options = new Map(categories.map((category) => [category.name, category.name]));

    for (const product of products ?? []) {
      const category = product.category?.trim() || "SIN RUBRO";
      options.set(category, categoryLabel(category));
    }

    return [...options.entries()].sort((a, b) => a[1].localeCompare(b[1], "es"));
  }, [products, categories]);

  return (
    <AppShell
      title="Productos"
      subtitle="Catálogo, precios y control de stock en una sola vista"
      headerVariant="products"
      headerBadge={products ? `${products.length} productos` : "Productos"}
      headerBadgeTooltip="Cantidad total de productos disponibles en el catálogo, sin considerar los filtros de la lista."
    >
      <div className="space-y-4">
        {admin && stockTab === "in_stock" && (
          <Card className="overflow-hidden border-[rgba(48,89,75,0.32)] bg-[linear-gradient(120deg,var(--eucalyptus-soft),white_58%,var(--cream-soft))]">
            <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5">
              <div>
                <h2 className="text-lg font-semibold">Capital invertido en stock</h2>
                <p className="mt-1 text-sm text-[var(--muted)]">Todo el catálogo con stock, incluido el stock bajo. Se toma el costo registrado como importe sin IVA.</p>
                {stockCapital.missingVat > 0 && <p className="mt-1 text-sm text-[var(--danger)]">{stockCapital.missingVat} productos con stock no tienen IVA configurado; el total con IVA no está disponible.</p>}
              </div>
              <div className="flex flex-wrap gap-3">
                <div className="rounded-xl bg-white px-4 py-2 shadow-[var(--shadow-sm)]"><p className="text-xs font-semibold text-[var(--muted)]">Costo sin IVA</p><p className="text-xl font-bold text-[var(--success)]">{products ? formatCurrency(stockCapital.withoutVat) : "—"}</p></div>
                <div className="rounded-xl bg-white px-4 py-2 shadow-[var(--shadow-sm)]"><p className="text-xs font-semibold text-[var(--muted)]">Costo con IVA</p><p className="text-xl font-bold text-[var(--success)]">{products && !stockCapital.missingVat ? formatCurrency(stockCapital.withVat) : "—"}</p></div>
              </div>
            </CardContent>
          </Card>
        )}

            <Card className="border-[var(--whole-wheat)] bg-[linear-gradient(145deg,#ffffff,var(--peach-soft))]">
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--peach-soft)] text-[var(--primary-strong)]">
                      <Boxes className="h-5 w-5" />
                    </span>
                    <div>
                      <CardDescription>Catálogo</CardDescription>
                      <CardTitle>Buscar y filtrar</CardTitle>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--muted)]">
                    <Filter className="h-4 w-4" />
                    <span>
                      {pageLoading ? "Buscando productos..." : pageData ? `${pageData.total} resultados` : "Resultados no disponibles"}
                    </span>
                    <Button asChild className="bg-[#6552ad] hover:bg-[#554498]"><Link href="/products/new"><PackagePlus className="h-4 w-4" />Agregar producto</Link></Button>
                    {admin && <Button type="button" variant="outline" disabled={!products?.length} onClick={() => setPriceUpdateOpen(true)}>
                      <Percent className="h-4 w-4" /> Actualizar precios
                    </Button>}
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Filtrar productos por stock">
                  {([
                    ["in_stock", "Con stock"],
                    ["out_of_stock", "Sin stock"],
                    ["low_stock", "Stock bajo"],
                  ] as const).map(([value, label]) => (
                    <Button key={value} type="button" role="tab" aria-selected={stockTab === value} variant={stockTab === value ? "default" : "outline"} onClick={() => { setStockTab(value); setPage(1); }}>{label}{products ? ` (${value === "in_stock" ? products.filter(product => product.stock > 0).length : value === "out_of_stock" ? outOfStockProducts.length : warningProducts.length})` : ""}</Button>
                  ))}
                </div>
                <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_260px]">
                  <div className="space-y-2">
                    <Label htmlFor="product-search">Buscar producto</Label>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
                      <Input
                        id="product-search"
                        value={search}
                        onChange={(event) => { setSearch(event.target.value); setPage(1); }}
                        placeholder="Nombre, código o proveedor"
                        className="pl-11"
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="product-category-filter">Categoría</Label>
                    <Select
                      id="product-category-filter"
                      value={categoryFilter}
                      onChange={(event) => { setCategoryFilter(event.target.value); setPage(1); }}
                    >
                      <option value="all">Todas las categorías</option>
                      {categoryOptions.map(([category, label]) => (
                        <option key={category} value={category}>
                          {label}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>
              </CardContent>
            </Card>

        {pageLoading ? <Skeleton className="h-[520px]" /> : pageData ? (
          <ProductTable products={pageData.items} page={pageData.page} total={pageData.total} totalPages={pageData.totalPages} onPageChange={setPage} onDelete={handleDelete} />
        ) : null}
        {isError && !products ? (
          <Card className="bg-white/95">
            <CardContent className="p-4 text-sm text-[var(--danger)]">
              Error al cargar productos desde la API.
            </CardContent>
          </Card>
        ) : null}
      </div>

      {priceUpdateOpen && products ? (
        <PriceUpdateModal products={products} onClose={() => setPriceUpdateOpen(false)} />
      ) : null}

      {scannerModal ? (
        <Modal label="Producto escaneado" onClose={closeScannerModal}>
          <ModalPanel className="max-w-6xl p-3 sm:p-6">
            <div className="mb-4 flex items-start justify-between gap-4">
              <div className="flex min-w-0 items-start gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--eucalyptus-soft)] text-[var(--primary-strong)]">
                  <ScanBarcode className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--muted)]">
                    Escaneo desde productos
                  </p>
                  <h2 className="mt-1 text-2xl font-semibold text-[var(--foreground)]">
                    {scannerModal.mode === "edit" ? "Editar producto escaneado" : "Crear producto escaneado"}
                  </h2>
                  <p className="mt-2 text-sm text-[var(--muted)]">
                    Código detectado: <span className="font-semibold text-[var(--foreground)]">{scannerModal.barcode}</span>
                  </p>
                </div>
              </div>

              <Button variant="outline" size="icon" onClick={closeScannerModal} aria-label="Cerrar modal de escaneo">
                <X className="h-4 w-4" />
              </Button>
            </div>

            <ProductForm
              catalog={products}
              productId={scannerModal.mode === "edit" ? scannerModal.product.id : undefined}
              key={`${scannerModal.mode}-${scannerModal.mode === "edit" ? scannerModal.product.id : scannerModal.barcode}`}
              mode={scannerModal.mode}
              initialValues={
                scannerModal.mode === "edit"
                  ? {
                      name: scannerModal.product.name,
                      barcode: scannerModal.product.barcode ?? "",
                      alternateBarcodes: scannerModal.product.alternateBarcodes ?? [],
                      price: scannerModal.product.price,
                      cost: scannerModal.product.cost,
                      profitPercentage: scannerModal.product.profitPercentage,
                      stock: scannerModal.product.stock,
                      category: scannerModal.product.category ?? "SIN RUBRO",
                      supplier: scannerModal.product.supplier ?? "",
                      supplierId: scannerModal.product.supplierId,
                      minimumStock: scannerModal.product.minimumStock,
                      vatTreatment: scannerModal.product.vatTreatment,
                    }
                  : buildScannedProduct(scannerModal.barcode)
              }
              isLoading={createProduct.isPending || updateProduct.isPending}
              onSubmit={async (values) => {
                try {
                  if (scannerModal.mode === "edit") {
                    await updateProduct.mutateAsync({
                      id: scannerModal.product.id,
                      payload: values,
                    });
                    toast.success(`Producto actualizado: ${values.name}.`);
                  } else {
                    await createProduct.mutateAsync(values);
                    toast.success(`Producto creado para el código ${scannerModal.barcode}.`);
                  }

                  closeScannerModal();
                } catch (error) {
                  const message =
                    error instanceof Error
                      ? error.message
                      : scannerModal.mode === "edit"
                        ? "No se pudo actualizar el producto escaneado."
                        : "No se pudo crear el producto escaneado.";
                  toast.error(message);
                }
              }}
            />
          </ModalPanel>
        </Modal>
      ) : null}
    </AppShell>
  );
}
