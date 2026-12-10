"use client";

import { matchesBarcode } from "@/lib/api/products";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Boxes, Filter, PackagePlus, Percent, ScanBarcode, Search, TriangleAlert, X } from "lucide-react";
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
import { useCreateProduct, useDeleteProduct, useProducts, useProductsPage, useUpdateProduct, useProductCategories } from "@/lib/hooks/use-products";
import { type CreateProductInput, type Product } from "@/lib/api";
import { useUsbBarcodeScanner } from "@/lib/hooks/use-usb-barcode-scanner";
import { useStore } from "@/store/useStore";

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
  const pageQuery = useProductsPage({
    page,
    limit: PRODUCT_TABLE_PAGE_SIZE,
    search: debouncedSearch,
    category: categoryFilter === "all" ? undefined : categoryFilter,
  }, search.trim() === debouncedSearch);
  const pageData = pageQuery.data;
  const pageLoading = search.trim() !== debouncedSearch || pageQuery.isLoading || pageQuery.isFetching;
  const [lowStockModalOpen, setLowStockModalOpen] = useState(false);
  const [lowStockSearch, setLowStockSearch] = useState("");
  const [attentionTab, setAttentionTab] = useState<"warning" | "out_of_stock">("warning");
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
  const activeAttentionProducts = useMemo(
    () => (attentionTab === "warning" ? warningProducts : outOfStockProducts),
    [attentionTab, outOfStockProducts, warningProducts],
  );
  const lowStockSearchResults = useMemo(() => {
    const normalizedSearch = lowStockSearch.trim().toLowerCase();

    if (!normalizedSearch) {
      return activeAttentionProducts;
    }

    return activeAttentionProducts.filter((product) =>
      matchesBarcode(product, normalizedSearch) ||
      [product.name, product.supplier ?? "", product.category ?? "", categoryLabel(product.category)]
        .join(" ").toLowerCase().includes(normalizedSearch),
    );
  }, [activeAttentionProducts, lowStockSearch]);
  const visibleLowStockProducts = lowStockSearchResults.slice(0, 6);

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
      headerBadge={products ? `${products.length} productos` : !search.trim() && categoryFilter === "all" && pageData ? `${pageData.total} productos` : "Productos"}
      headerBadgeTooltip="Cantidad total de productos disponibles en el catálogo, sin considerar los filtros de la lista."
    >
      <div className="space-y-4">
        <Card className="overflow-hidden border-[#eadcae] bg-[linear-gradient(145deg,#fffdf7,#fff8e7)]">
          <CardHeader className="relative pb-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#fff0c9] text-[#a96c08]">
                  <TriangleAlert className="h-5 w-5" />
                </span>
                <div>
                  <CardDescription>Control de inventario</CardDescription>
                  <CardTitle className="mt-1 text-xl">Productos que necesitan atención</CardTitle>
                  <p className="mt-2 text-sm text-[var(--muted)]">
                    {isLoading ? "Cargando alertas..." : isError && !products ? "No se pudieron cargar las alertas." : `${lowStockProducts.length} con stock bajo · ${outOfStockProducts.length} sin stock`}
                  </p>
                </div>
              </div>
              
              <Button asChild className="bg-[#6552ad] hover:bg-[#554498]">
                <Link href="/products/new"><PackagePlus className="h-4 w-4" />Agregar producto</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {Array.from({ length: 3 }).map((_, index) => (
                  <Skeleton key={index} className="h-28" />
                ))}
              </div>
            ) : isError && !products ? (
              <p className="p-4 text-sm text-[var(--danger)]">No se pudieron cargar las alertas de stock.</p>
            ) : lowStockProducts.length ? (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant={attentionTab === "warning" ? "default" : "outline"}
                    onClick={() => setAttentionTab("warning")}
                  >
                    Stock bajo ({warningProducts.length})
                  </Button>
                  <Button
                    type="button"
                    variant={attentionTab === "out_of_stock" ? "default" : "outline"}
                    onClick={() => setAttentionTab("out_of_stock")}
                  >
                    Sin stock ({outOfStockProducts.length})
                  </Button>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <div className="relative min-w-0 flex-1">
                    <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
                    <Input
                      value={lowStockSearch}
                      onChange={(event) => setLowStockSearch(event.target.value)}
                      placeholder="Buscar producto"
                      className="pl-11"
                    />
                  </div>
                  <Button variant="outline" onClick={() => setLowStockModalOpen(true)}>
                    Ver todos
                  </Button>
                </div>

                {visibleLowStockProducts.length ? (
                  <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                    {visibleLowStockProducts.map((product) => (
                      <div
                        key={product.id}
                        className={
                          attentionTab === "warning"
                            ? "rounded-2xl border border-[rgba(255,179,0,0.25)] bg-[rgba(255,179,0,0.08)] p-3"
                            : "rounded-2xl border border-[rgba(212,61,51,0.22)] bg-[rgba(212,61,51,0.08)] p-3"
                        }
                      >
                        <div className="flex items-center gap-3">
                          <span
                            className={
                              attentionTab === "warning"
                                ? "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[rgba(255,179,0,0.18)] text-[#7A5200]"
                                : "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[rgba(212,61,51,0.16)] text-[var(--danger)]"
                            }
                          >
                            <TriangleAlert className="h-5 w-5" />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-[var(--foreground)]">
                              {product.name}
                            </p>
                            <p className="mt-1 text-xs text-[var(--muted)]">
                              {attentionTab === "warning"
                                ? `Stock ${product.stock} de mínimo ${product.minimumStock}`
                                : `Sin stock · mínimo ${product.minimumStock}`}
                            </p>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-white/70 p-4 text-sm text-[var(--muted)]">
                    {attentionTab === "warning"
                      ? "No hay productos con stock bajo que coincidan con la búsqueda."
                      : "No hay productos sin stock que coincidan con la búsqueda."}
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-[24px] border border-[var(--border)] bg-white/80 p-4 text-sm text-[var(--muted)]">
                No hay alertas de stock bajo en este momento.
              </div>
            )}
          </CardContent>
        </Card>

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
                    <Button type="button" variant="outline" disabled={!products?.length} onClick={() => setPriceUpdateOpen(true)}>
                      <Percent className="h-4 w-4" /> Actualizar precios
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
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

        {pageData?.offline ? <p className="text-sm text-[var(--muted)]">Sin conexión: se muestra el catálogo guardado en este dispositivo.</p> : null}
        {pageLoading ? <Skeleton className="h-[520px]" /> : pageData ? (
          <ProductTable products={pageData.items} page={pageData.page} total={pageData.total} totalPages={pageData.totalPages} onPageChange={setPage} onDelete={handleDelete} />
        ) : null}
        {pageQuery.isError ? (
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

      {lowStockModalOpen ? (
        <Modal label="Alertas de stock" onClose={() => setLowStockModalOpen(false)}>
          <ModalPanel className="flex max-w-4xl flex-col overflow-hidden">
            <div className="flex items-start justify-between gap-4 border-b border-[var(--border)] p-4 sm:p-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--muted)]">
                  Atención de stock
                </p>
                <h2 className="mt-1 text-2xl font-semibold text-[var(--foreground)]">
                  {attentionTab === "warning"
                    ? `${warningProducts.length} productos con stock bajo`
                    : `${outOfStockProducts.length} productos sin stock`}
                </h2>
              </div>
              <Button
                variant="outline"
                size="icon"
                onClick={() => setLowStockModalOpen(false)}
                aria-label="Cerrar alertas de stock"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-5">
              <div className="mb-4 flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant={attentionTab === "warning" ? "default" : "outline"}
                  onClick={() => setAttentionTab("warning")}
                >
                  Stock bajo ({warningProducts.length})
                </Button>
                <Button
                  type="button"
                  variant={attentionTab === "out_of_stock" ? "default" : "outline"}
                  onClick={() => setAttentionTab("out_of_stock")}
                >
                  Sin stock ({outOfStockProducts.length})
                </Button>
              </div>
              <div className="space-y-2">
                {lowStockSearchResults.length ? lowStockSearchResults.map((product) => {
                  const shortage = Math.max((product.minimumStock ?? 0) - product.stock, 0);

                  return (
                    <div
                      key={product.id}
                      className="grid gap-3 rounded-2xl border border-[var(--border)] bg-white/84 p-3 sm:grid-cols-[minmax(0,1fr)_160px_120px]"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[var(--foreground)]">
                          {product.name}
                        </p>
                        <p className="mt-1 text-xs text-[var(--muted)]">
                          {product.supplier || categoryLabel(product.category) || "Ítem manual"}
                        </p>
                      </div>
                      <div className="text-sm text-[var(--muted)]">
                        {attentionTab === "warning"
                          ? `Stock ${product.stock} de ${product.minimumStock}`
                          : `Sin stock de ${product.minimumStock}`}
                      </div>
                      <div
                        className={
                          attentionTab === "warning"
                            ? "text-sm font-semibold text-[#7A5200]"
                            : "text-sm font-semibold text-[var(--danger)]"
                        }
                      >
                        {attentionTab === "warning" ? `Faltan ${shortage}` : "Reposición urgente"}
                      </div>
                    </div>
                  );
                }) : (
                  <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-white/70 p-6 text-center text-sm text-[var(--muted)]">
                    {attentionTab === "warning"
                      ? "No hay productos con stock bajo que coincidan con la búsqueda."
                      : "No hay productos sin stock que coincidan con la búsqueda."}
                  </div>
                )}
              </div>
            </div>
          </ModalPanel>
        </Modal>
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
