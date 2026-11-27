"use client";
import { collectExcelPages, excelTable, excelDate } from "@/lib/excel";

import { PurchaseDetailModal, type PurchaseRow } from "@/components/purchases/purchase-detail-modal";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  Eye,
  Minus,
  Package,
  Plus,
  Search,
  ShoppingBasket,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { AppShell } from "@/components/layout/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal, ModalPanel } from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import type { Product } from "@/lib/api";
import { apiRequest } from "@/lib/api/client";
import { getProductByBarcode, matchesBarcode } from "@/lib/api/products";
import { getSuppliers, type Supplier } from "@/lib/api/suppliers";
import { useProducts } from "@/lib/hooks/use-products";
import { useSettings } from "@/lib/hooks/use-settings";
import { useUsbBarcodeScanner } from "@/lib/hooks/use-usb-barcode-scanner";
import { downloadPurchaseOrderPdf } from "@/lib/printing/purchase-order-pdf";
import { formatCurrency, matchesSearchTokens, normalizeSearchText } from "@/lib/utils";
import { useStore } from "@/store/useStore";

type PurchaseList = { items: PurchaseRow[]; total: number; page: number };
type CreatePurchaseResponse = {
  purchase: {
    _id: string;
    supplier: string;
    total: number;
    purchaseNumber?: number;
    invoiceNumber?: string;
    notes?: string;
    createdAt: string;
  };
  itemDetails: Array<{
    productId: string;
    name: string;
    barcode?: string;
    quantity: number;
    cost: number;
    price: number;
  }>;
  supplierDetails: {
    name: string;
    address?: string;
    phone?: string;
    email?: string;
    documentNumber?: string;
  };
};

type PurchaseCartItem = {
  product: Product;
  quantity: number;
  cost: string;
  price: string;
};

function getInitials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function normalizeBarcode(value: string) {
  return value.trim().replace(/\s+/g, "").toLowerCase();
}

export default function PurchasesPage() {
  const queryClient = useQueryClient();
  const { data: settings } = useSettings();
  const setSuppressGlobalScanner = useStore((state) => state.setSuppressGlobalScanner);

  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<PurchaseRow | null>(null);
  const [creating, setCreating] = useState(false);

  const [supplierQuery, setSupplierQuery] = useState("");
  const [selectedSupplier, setSelectedSupplier] = useState<Supplier | null>(null);
  const [supplierDropdownOpen, setSupplierDropdownOpen] = useState(false);
  const [productSearch, setProductSearch] = useState("");
  const [cart, setCart] = useState<PurchaseCartItem[]>([]);
  const [notes, setNotes] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [isResolvingScan, setIsResolvingScan] = useState(false);

  const productSearchInputRef = useRef<HTMLInputElement | null>(null);
  const lastScannedRef = useRef<{ code: string; at: number } | null>(null);

  const purchases = useQuery({
    queryKey: ["purchases", page],
    queryFn: ({ signal }) => apiRequest<PurchaseList>(`/purchases?page=${page}`, { signal }),
  });
  const suppliers = useQuery({
    queryKey: ["suppliers"],
    queryFn: ({ signal }) => getSuppliers(signal),
    enabled: creating,
  });
  const productsQuery = useProducts();
  useEffect(() => {
    setSuppressGlobalScanner(creating);
    return () => setSuppressGlobalScanner(false);
  }, [creating, setSuppressGlobalScanner]);

  const activeSuppliers = useMemo(
    () => (suppliers.data ?? []).filter((supplier) => !supplier.inactive),
    [suppliers.data],
  );

  const filteredSuppliers = useMemo(() => {
    const query = normalizeSearchText(supplierQuery);
    if (!query) {
      return activeSuppliers.slice(0, 8);
    }
    return activeSuppliers
      .filter((supplier) =>
        matchesSearchTokens(
          query,
          supplier.name,
          supplier.documentNumber ?? "",
          supplier.phone ?? "",
        ),
      )
      .slice(0, 8);
  }, [activeSuppliers, supplierQuery]);

  const visibleProducts = useMemo(() => {
    const list = productsQuery.data ?? [];
    const query = normalizeSearchText(productSearch);
    if (!query) {
      return list.slice(0, 30);
    }
    return list
      .filter(
        (product) =>
          matchesBarcode(product, query) ||
          matchesSearchTokens(
            query,
            product.name,
            product.barcode ?? "",
            ...(product.alternateBarcodes ?? []),
          ),
      )
      .slice(0, 40);
  }, [productSearch, productsQuery.data]);

  const addProductToCart = useCallback((product: Product) => {
    setCart((current) => {
      const existing = current.find((item) => item.product.id === product.id);
      if (existing) {
        return current.map((item) =>
          item.product.id === product.id ? { ...item, quantity: item.quantity + 1 } : item,
        );
      }
      return [
        {
          product,
          quantity: 1,
          cost: String(product.cost ?? 0),
          price: String(product.price ?? 0),
        },
        ...current,
      ];
    });
  }, []);

  const handleBarcodeInput = useCallback(
    async (rawCode: string, source: "usb" | "manual") => {
      const code = normalizeBarcode(rawCode);
      if (!code) return;

      const now = Date.now();
      const last = lastScannedRef.current;
      if (last && last.code === code && now - last.at < 1000) {
        return;
      }
      lastScannedRef.current = { code, at: now };

      const list = productsQuery.data ?? [];
      const cached = list.find((product) => matchesBarcode(product, code));
      let matched = cached ?? null;

      if (!matched) {
        setIsResolvingScan(true);
        matched = await getProductByBarcode(code).catch(() => null);
        setIsResolvingScan(false);
      }

      if (!matched) {
        toast.error(`No se encontró ningún producto con el código ${code}.`);
        return;
      }

      addProductToCart(matched);
      setProductSearch("");
      toast.success(
        `Agregado: ${matched.name}${source === "usb" ? " (escáner)" : ""}`,
      );
    },
    [addProductToCart, productsQuery.data],
  );

  useUsbBarcodeScanner({
    enabled: creating && !isResolvingScan,
    onScan: (code) => {
      void handleBarcodeInput(code, "usb");
    },
  });

  const updateCartItem = (
    productId: string,
    patch: Partial<Pick<PurchaseCartItem, "quantity" | "cost" | "price">>,
  ) => {
    setCart((current) =>
      current.map((item) => (item.product.id === productId ? { ...item, ...patch } : item)),
    );
  };

  const removeCartItem = (productId: string) => {
    setCart((current) => current.filter((item) => item.product.id !== productId));
  };

  const closeCreateModal = () => {
    setCreating(false);
    setSupplierQuery("");
    setSelectedSupplier(null);
    setSupplierDropdownOpen(false);
    setProductSearch("");
    setCart([]);
    setNotes("");
    setInvoiceNumber("");
  };

  const create = useMutation({
    mutationFn: () =>
      apiRequest<CreatePurchaseResponse>("/purchases", {
        method: "POST",
        body: {
          supplierId: selectedSupplier!.id,
          invoiceNumber: invoiceNumber.trim(),
          notes: notes.trim() || undefined,
          items: cart.map((item) => ({
            productId: item.product.id,
            quantity: item.quantity,
            cost: Number(item.cost),
            price: Number(item.price),
          })),
        },
      }),
    onSuccess: (response) => {
      const hasPriceChanges = cart.some(
        (item) => Number(item.price) !== Number(item.product.price),
      );
      void queryClient.invalidateQueries({ queryKey: ["purchases"] });
      void queryClient.invalidateQueries({ queryKey: ["supplier-purchases"] });
      if (hasPriceChanges) {
        void queryClient.invalidateQueries({ queryKey: ["products"] });
      }

      const orderNumber = response.purchase.invoiceNumber || (response.purchase.purchaseNumber
        ? String(response.purchase.purchaseNumber).padStart(4, "0")
        : response.purchase._id.slice(-6).toUpperCase());

      downloadPurchaseOrderPdf({
        orderNumber,
        date: response.purchase.createdAt,
        supplier: response.supplierDetails,
        business: {
          name: settings?.business.name ?? "Milan",
          address: settings?.business.address ?? "",
          cuil: settings?.business.arcaCuil ?? "",
          email: settings?.profile.email ?? "",
        },
        items: response.itemDetails.map((item) => ({
          description: item.name,
          barcode: item.barcode,
          quantity: item.quantity,
          unitCost: item.cost,
        })),
        notes: response.purchase.notes,
        total: response.purchase.total,
      });

      toast.success(
        hasPriceChanges
          ? "Compra registrada, precios actualizados y PDF generado (sin modificar stock)."
          : "Compra registrada y comprobante PDF generado (sin modificar stock).",
      );
      closeCreateModal();
      setPage(1);
    },
    onError: (error) => toast.error(error.message),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!invoiceNumber.trim()) {
      toast.error("Ingresá el número de factura.");
      return;
    }
    if (!selectedSupplier) {
      toast.error("Seleccioná un proveedor de la lista.");
      return;
    }
    if (!cart.length) {
      toast.error("Agregá al menos un producto a la compra.");
      return;
    }
    const hasInvalidItem = cart.some((item) => {
      const cost = Number(item.cost);
      const price = Number(item.price);
      return (
        !Number.isSafeInteger(item.quantity) ||
        item.quantity <= 0 ||
        item.cost.trim() === "" ||
        !Number.isFinite(cost) ||
        cost < 0 ||
        item.price.trim() === "" ||
        !Number.isFinite(price) ||
        price < 0
      );
    });
    if (hasInvalidItem) {
      toast.error("Revisá las cantidades, costos y precios ingresados.");
      return;
    }
    create.mutate();
  }

  const cartUnits = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart],
  );
  const cartTotal = useMemo(
    () =>
      cart.reduce(
        (sum, item) => sum + item.quantity * (Number.isFinite(Number(item.cost)) ? Number(item.cost) : 0),
        0,
      ),
    [cart],
  );

  return (
    <AppShell
      excelExport={{
        fileName: "compras",
        disabled: purchases.isPending || purchases.isError,
        sheets: async () => [
          excelTable(
            "Compras",
            await collectExcelPages(
              (page) => apiRequest<PurchaseList>(`/purchases?page=${page}`),
              (row) => row.source + ":" + row.id,
            ),
            [
              ["ID", (p) => p.id],
              ["Fecha", (p) => excelDate(p.date)],
              ["Origen", (p) => (p.source === "dsi" ? "DSI" : "Milan")],
              ["Proveedor", (p) => p.supplier],
              ["Comprobante", (p) => p.document],
              ["Número", (p) => p.number],
              ["Estado", (p) => (p.cancelled ? "Anulada" : "Vigente")],
              [
                "Orden de pago",
                (p) =>
                  p.hasPaymentOrder == null
                    ? "Sin determinar"
                    : p.hasPaymentOrder
                      ? "Sí"
                      : "No",
              ],
              ["Total", (p) => p.total],
            ],
          ),
        ],
      }}
      title="Compras"
      subtitle="Registrá compras y consultá los comprobantes anteriores."
    >
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2">
            <ShoppingBasket className="h-5 w-5" /> Compras
          </CardTitle>
          <Button onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" /> Nueva compra
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-[var(--muted)]">
            Las compras registradas no modifican el stock. Al confirmar una compra podés actualizar el precio de venta si cambió y se descarga la orden de compra en PDF.
          </p>
          <p className="text-sm text-[var(--muted)]">
            La orden de pago es un documento por el total del comprobante; no registra un pago efectivo.
          </p>
          {purchases.isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
            </div>
          ) : purchases.isError ? (
            <div role="alert" className="space-y-2">
              <p>No se pudieron cargar las compras: {purchases.error.message}</p>
              <Button variant="outline" size="sm" onClick={() => void purchases.refetch()}>
                Reintentar
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-[var(--border)]">
              <Table>
                <TableHeader>
                  <TableRow className="bg-[#fbf8f6] hover:bg-[#fbf8f6]">
                    <TableHead>Fecha</TableHead>
                    <TableHead>Proveedor</TableHead>
                    <TableHead>Comprobante</TableHead>
                    <TableHead>Importe</TableHead>
                    <TableHead>Orden de pago</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {purchases.data?.items.map((row) => (
                    <TableRow key={`${row.source}-${row.id}`}>
                      <TableCell>
                        {row.source === "dsi"
                          ? row.date.slice(0, 10).split("-").reverse().join("/")
                          : new Intl.DateTimeFormat("es-AR", {
                              timeZone: "America/Argentina/Buenos_Aires",
                            }).format(new Date(row.date))}
                      </TableCell>
                      <TableCell>{row.supplier}</TableCell>
                      <TableCell>
                        {row.document ? `${row.document} ${row.number ?? ""}`.trim() : "Compra"}{" "}
                        {row.cancelled && <Badge variant="outline">Anulado</Badge>}
                      </TableCell>
                      <TableCell className="font-semibold tabular-nums">
                        {formatCurrency(row.total)}
                      </TableCell>
                      <TableCell>
                        {row.cancelled ? "—" : (
                          <Badge variant="outline">
                            {row.hasPaymentOrder === true ? "Orden de pago asociada"
                              : row.hasPaymentOrder === false ? "Falta orden de pago"
                              : "No se pudo verificar"}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="space-x-2 whitespace-nowrap text-right">
                        <Button size="sm" variant="outline" onClick={() => setSelected(row)}>
                          <Eye className="h-4 w-4" /> Ver
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {!purchases.data?.items.length && (
                <p className="py-6 text-center text-sm text-[var(--muted)]">
                  No hay comprobantes para mostrar.
                </p>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-end gap-3 text-sm">
            <span>
              Página {page} · {purchases.data?.total ?? 0} registros
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={page === 1}
              onClick={() => setPage(page - 1)}
            >
              Anterior
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!purchases.data || page * 25 >= purchases.data.total}
              onClick={() => setPage(page + 1)}
            >
              Siguiente
            </Button>
          </div>
        </CardContent>
      </Card>

      {creating && (
        <Modal
          label="Nueva compra"
          onClose={() => {
            if (!create.isPending) closeCreateModal();
          }}
        >
          <ModalPanel className="max-w-5xl">
            <form onSubmit={submit} className="flex flex-col">
              <div className="flex items-start justify-between gap-3 border-b px-4 py-4 sm:px-6">
                <div>
                  <h2 className="text-xl font-semibold">Nueva compra</h2>
                  <p className="mt-1 text-sm text-[var(--muted)]">
                    Buscá el proveedor, escaneá o agregá productos y generá la orden de compra en PDF.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={create.isPending}
                  onClick={closeCreateModal}
                  aria-label="Cerrar nueva compra"
                >
                  <X className="h-5 w-5" />
                </Button>
              </div>

              {(suppliers.isError || productsQuery.isError) && (
                <div role="alert" className="mx-4 mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800 sm:mx-6">
                  No se pudieron cargar proveedores o productos. Cerrá e intentá nuevamente.
                </div>
              )}

              <div className="border-b px-4 py-4 sm:px-6">
                <Label htmlFor="invoice-number">Número de factura</Label>
                <Input id="invoice-number" value={invoiceNumber} onChange={(event) => setInvoiceNumber(event.target.value)} required maxLength={100} placeholder="Ingresá el número de factura" />
              </div>
              <div className="border-b px-4 py-4 sm:px-6">
                <Label htmlFor="purchase-supplier-search">Proveedor</Label>
                {selectedSupplier ? (
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--primary)]/40 bg-[var(--cream)]/40 px-4 py-3">
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
                        <Check className="h-4 w-4 text-[var(--primary-strong)]" />
                        {selectedSupplier.name}
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--muted)]">
                        {[selectedSupplier.documentNumber, selectedSupplier.phone, selectedSupplier.address]
                          .filter(Boolean)
                          .join(" · ") || "Sin datos adicionales"}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSelectedSupplier(null);
                        setSupplierQuery("");
                        setSupplierDropdownOpen(true);
                      }}
                    >
                      Cambiar
                    </Button>
                  </div>
                ) : (
                  <div className="mt-2">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
                      <Input
                        id="purchase-supplier-search"
                        value={supplierQuery}
                        onFocus={() => setSupplierDropdownOpen(true)}
                        onChange={(event) => {
                          setSupplierQuery(event.target.value);
                          setSupplierDropdownOpen(true);
                        }}
                        placeholder="Escribí para buscar proveedor por nombre, CUIT o teléfono..."
                        className="pl-11"
                        autoComplete="off"
                      />
                    </div>
                    {supplierDropdownOpen && (
                      <div className="mt-2 max-h-52 overflow-y-auto overscroll-contain rounded-2xl border border-[var(--border)] bg-white shadow-lg">
                        {suppliers.isLoading ? (
                          <p className="p-3 text-sm text-[var(--muted)]">Cargando proveedores...</p>
                        ) : filteredSuppliers.length ? (
                          filteredSuppliers.map((supplier) => (
                            <button
                              key={supplier.id}
                              type="button"
                              onClick={() => {
                                setSelectedSupplier(supplier);
                                setSupplierQuery(supplier.name);
                                setSupplierDropdownOpen(false);
                              }}
                              className="flex w-full items-center justify-between gap-3 border-b px-4 py-2.5 text-left transition-colors last:border-b-0 hover:bg-[var(--background)]"
                            >
                              <div className="min-w-0">
                                <p className="truncate text-sm font-semibold text-[var(--foreground)]">
                                  {supplier.name}
                                </p>
                                <p className="truncate text-xs text-[var(--muted)]">
                                  {[supplier.documentNumber, supplier.phone].filter(Boolean).join(" · ") || "Proveedor activo"}
                                </p>
                              </div>
                              <span className="shrink-0 text-xs font-medium text-[var(--primary-strong)]">
                                Seleccionar
                              </span>
                            </button>
                          ))
                        ) : (
                          <p className="p-3 text-sm text-[var(--muted)]">
                            No se encontraron proveedores activos con esa búsqueda.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="grid min-w-0 gap-5 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] sm:px-6">
                <section className="min-w-0 space-y-3">
                  <Label htmlFor="purchase-product-search">Buscar producto</Label>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
                    <Input
                      ref={productSearchInputRef}
                      id="purchase-product-search"
                      value={productSearch}
                      onChange={(event) => setProductSearch(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          const trimmed = productSearch.trim();
                          if (!trimmed) return;
                          const exactBarcode = (productsQuery.data ?? []).find((product) =>
                            matchesBarcode(product, trimmed),
                          );
                          if (exactBarcode) {
                            addProductToCart(exactBarcode);
                            setProductSearch("");
                            toast.success(`Agregado: ${exactBarcode.name}`);
                          } else if (visibleProducts.length === 1) {
                            addProductToCart(visibleProducts[0]);
                            setProductSearch("");
                            toast.success(`Agregado: ${visibleProducts[0].name}`);
                          } else {
                            void handleBarcodeInput(trimmed, "manual");
                          }
                        }
                      }}
                      placeholder="Nombre o código de barras (Enter para agregar)"
                      className="pl-11"
                      autoComplete="off"
                    />
                  </div>

                  <div className="max-h-72 overflow-y-auto overscroll-contain rounded-2xl border border-[var(--border)] bg-white md:max-h-[26rem]">
                    {productsQuery.isLoading ? (
                      <div className="space-y-2 p-3">
                        <Skeleton className="h-14" />
                        <Skeleton className="h-14" />
                        <Skeleton className="h-14" />
                      </div>
                    ) : visibleProducts.length ? (
                      visibleProducts.map((product) => {
                        const inCart = cart.find((item) => item.product.id === product.id)?.quantity ?? 0;
                        return (
                          <div
                            key={product.id}
                            className="flex items-center justify-between gap-3 border-b p-3 last:border-b-0"
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <div
                                aria-hidden="true"
                                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--background)] text-xs font-bold text-[var(--primary-strong)]"
                              >
                                {getInitials(product.name) || <Package className="h-4 w-4" />}
                              </div>
                              <div className="min-w-0">
                                <p className="break-words text-sm font-semibold text-[var(--foreground)]">
                                  {product.name}
                                </p>
                                <p className="mt-0.5 text-xs text-[var(--muted)]">
                                  {product.barcode ? `${product.barcode} · ` : ""}
                                  Costo {formatCurrency(product.cost)} · Venta {formatCurrency(product.price)}
                                  {inCart > 0 ? ` · ${inCart} en compra` : ""}
                                </p>
                              </div>
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="shrink-0"
                              onClick={() => addProductToCart(product)}
                              aria-label={`Agregar ${product.name}`}
                            >
                              <Plus className="h-4 w-4" /> Agregar
                            </Button>
                          </div>
                        );
                      })
                    ) : (
                      <p className="p-6 text-center text-sm text-[var(--muted)]">
                        No se encontraron productos para esa búsqueda.
                      </p>
                    )}
                  </div>
                </section>

                <section className="min-w-0 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-semibold">
                      Productos de la compra · {cartUnits} {cartUnits === 1 ? "unidad" : "unidades"}
                    </h3>
                    {cart.length > 0 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setCart([])}
                      >
                        Vaciar
                      </Button>
                    )}
                  </div>

                  <div className="max-h-96 space-y-3 overflow-y-auto overscroll-contain pr-1 md:max-h-[26rem]">
                    {cart.length ? (
                      cart.map((item) => {
                        const unitCost = Number(item.cost);
                        const unitPrice = Number(item.price);
                        const priceChanged =
                          item.price.trim() !== "" &&
                          Number.isFinite(unitPrice) &&
                          unitPrice !== item.product.price;
                        const lineTotal =
                          item.quantity * (Number.isFinite(unitCost) ? unitCost : 0);

                        return (
                          <div
                            key={item.product.id}
                            className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex min-w-0 items-center gap-2.5">
                                <div
                                  aria-hidden="true"
                                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border)] bg-white text-xs font-bold text-[var(--primary-strong)]"
                                >
                                  {getInitials(item.product.name) || <Package className="h-4 w-4" />}
                                </div>
                                <div className="min-w-0">
                                  <p className="break-words text-sm font-semibold text-[var(--foreground)]">
                                    {item.product.name}
                                  </p>
                                  <p className="text-xs text-[var(--muted)]">
                                    {item.product.barcode || "Sin código"} · Stock actual: {item.product.stock}
                                  </p>
                                </div>
                              </div>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                aria-label={`Quitar ${item.product.name}`}
                                onClick={() => removeCartItem(item.product.id)}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>

                            <div className="mt-3 grid gap-3 sm:grid-cols-3">
                              <div className="space-y-1">
                                <Label htmlFor={`qty-${item.product.id}`} className="text-xs">
                                  Cantidad
                                </Label>
                                <div className="flex items-center gap-1 rounded-xl border border-[var(--border)] bg-white p-1">
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    className="h-7 w-7 rounded-lg"
                                    aria-label={`Restar ${item.product.name}`}
                                    disabled={item.quantity <= 1}
                                    onClick={() =>
                                      updateCartItem(item.product.id, {
                                        quantity: Math.max(1, item.quantity - 1),
                                      })
                                    }
                                  >
                                    <Minus className="h-3.5 w-3.5" />
                                  </Button>
                                  <Input
                                    id={`qty-${item.product.id}`}
                                    type="number"
                                    min={1}
                                    step={1}
                                    value={item.quantity}
                                    onChange={(event) => {
                                      const parsed = Number(event.target.value);
                                      if (Number.isSafeInteger(parsed) && parsed > 0) {
                                        updateCartItem(item.product.id, { quantity: parsed });
                                      }
                                    }}
                                    className="h-7 w-full min-w-0 border-0 bg-transparent p-0 text-center text-sm font-semibold shadow-none focus:outline-none"
                                  />
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    className="h-7 w-7 rounded-lg"
                                    aria-label={`Sumar ${item.product.name}`}
                                    onClick={() =>
                                      updateCartItem(item.product.id, {
                                        quantity: item.quantity + 1,
                                      })
                                    }
                                  >
                                    <Plus className="h-3.5 w-3.5" />
                                  </Button>
                                </div>
                              </div>

                              <div className="space-y-1">
                                <Label htmlFor={`cost-${item.product.id}`} className="text-xs">
                                  Costo unitario
                                </Label>
                                <Input
                                  id={`cost-${item.product.id}`}
                                  type="number"
                                  min={0}
                                  step={0.01}
                                  required
                                  value={item.cost}
                                  onChange={(event) =>
                                    updateCartItem(item.product.id, { cost: event.target.value })
                                  }
                                />
                              </div>

                              <div className="space-y-1">
                                <Label htmlFor={`price-${item.product.id}`} className="text-xs">
                                  Precio venta
                                </Label>
                                <Input
                                  id={`price-${item.product.id}`}
                                  type="number"
                                  min={0}
                                  step={0.01}
                                  required
                                  value={item.price}
                                  onChange={(event) =>
                                    updateCartItem(item.product.id, { price: event.target.value })
                                  }
                                />
                              </div>
                            </div>

                            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                              {priceChanged ? (
                                <span className="font-medium text-amber-700">
                                  Se actualizará el precio de venta (antes {formatCurrency(item.product.price)})
                                </span>
                              ) : (
                                <span className="text-[var(--muted)]">
                                  Precio catálogo sin cambios
                                </span>
                              )}
                              <span className="text-sm font-semibold tabular-nums text-[var(--foreground)]">
                                Subtotal: {formatCurrency(lineTotal)}
                              </span>
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-white/60 p-8 text-center text-sm text-[var(--muted)]">
                        Escaneá un código de barras o agregá productos desde la lista.
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5 pt-1">
                    <Label htmlFor="purchase-notes" className="text-xs">
                      Comentarios o instrucciones especiales (opcional)
                    </Label>
                    <Textarea
                      id="purchase-notes"
                      value={notes}
                      onChange={(event) => setNotes(event.target.value)}
                      placeholder="Ej: Entregar por depósito, horario de recepción, condiciones..."
                      className="min-h-16"
                      maxLength={2000}
                    />
                  </div>
                </section>
              </div>

              <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t bg-white px-4 py-3 sm:px-6">
                <div aria-live="polite">
                  <p className="text-xs text-[var(--muted)]">
                    {cartUnits} {cartUnits === 1 ? "unidad" : "unidades"} · No modifica el stock
                  </p>
                  <p className="text-xl font-semibold tabular-nums">
                    Total: {formatCurrency(cartTotal)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={create.isPending}
                    onClick={closeCreateModal}
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="submit"
                    disabled={
                      create.isPending ||
                      suppliers.isLoading ||
                      productsQuery.isLoading ||
                      suppliers.isError ||
                      productsQuery.isError
                    }
                  >
                    {create.isPending ? "Registrando..." : "Registrar compra"}
                  </Button>
                </div>
              </div>
            </form>
          </ModalPanel>
        </Modal>
      )}

      {selected && <PurchaseDetailModal selected={selected} onClose={() => setSelected(null)} />}
    </AppShell>
  );
}
