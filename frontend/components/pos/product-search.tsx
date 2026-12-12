"use client";
import { useRole } from "@/lib/auth/access";
import { MAX_SALE_UNITS } from "@/lib/sale-limits";
import { SupplierSelect } from "@/components/products/supplier-select";
import { InvoiceCheckoutDialog } from "@/components/invoice-checkout-dialog";

import { useProductCategories } from "@/lib/hooks/use-products";

import {
  Banknote,
  CircleCheck,
  CreditCard,
  Landmark,
  Minus,
  PackagePlus,
  Plus,
  ReceiptText,
  ScanLine,
  Search,
  ShoppingBag,
  SplitSquareVertical,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ModalPanel } from "@/components/ui/modal";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip } from "@/components/ui/tooltip";
import {
  type CartItem,
  type CreateProductInput,
  type PaymentAllocation,
  type PaymentMethod,
  type Product,
  type SaleInvoiceSelection,
  type SinglePaymentMethod,
} from "@/lib/api";
import { getProductsPage, resolveScannedProduct } from "@/lib/api/products";
import { useCreateProduct } from "@/lib/hooks/use-products";
import { cn, formatCurrency, normalizeSearchText } from "@/lib/utils";
import { PosFormPanel, useDraftField } from "@/store/pos-workspace";

type ProductSearchProps = {
  active: boolean;
  scan?: string;
  finishScan: () => void;

  products: Product[];
  cart: CartItem[];
  total: number;
  cartUnits?: number;
  isCatalogLoading?: boolean;
  isSubmitting?: boolean;
  onAddProduct: (product: Product) => Promise<boolean>;
  onUpdateQuantity: (productId: string, quantity: number) => void;
  onUpdatePrice: (productId: string, price: string) => void;
  onRemove: (productId: string) => void;
  onClearCart: () => void;
  onCheckout: (payload: {
    paymentMethod: PaymentMethod;
    invoiceType?: "consumer_final" | "fiscal_ticket";
    paymentBreakdown?: PaymentAllocation[];
    discountPercentage?: number;
    printRequested?: boolean;
  } & Partial<SaleInvoiceSelection>) => Promise<boolean>;
};

type ScanSource = "usb" | "manual";
type CreateModalMode = "scanned" | "custom";

const SINGLE_METHODS: SinglePaymentMethod[] = [
  "cash",
  "transfer",
  "credit_card",
  "debit_card",
];

const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: "Efectivo",
  transfer: "Transferencia",
  credit_card: "Tarjeta de crédito",
  debit_card: "Tarjeta de débito",
  mixed: "Mixto",
};

const PAYMENT_METHOD_ICONS: Record<PaymentMethod, React.ElementType> = {
  cash: Banknote,
  transfer: Landmark,
  credit_card: CreditCard,
  debit_card: CreditCard,
  mixed: SplitSquareVertical,
};

function normalizeBarcode(value: string) {
  return value.trim().replace(/\s+/g, "").toLowerCase();
}

function buildProductTemplate(barcodeValue: string): CreateProductInput {
  return {
    name: "",
    barcode: barcodeValue,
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

function splitMixedAmounts(total: number, methods: SinglePaymentMethod[]) {
  if (!methods.length) {
    return {
      cash: "",
      transfer: "",
      credit_card: "",
      debit_card: "",
    };
  }

  const base = Number((total / methods.length).toFixed(2));
  const output: Record<SinglePaymentMethod, string> = {
    cash: "",
    transfer: "",
    credit_card: "",
    debit_card: "",
  };

  let assigned = 0;
  methods.forEach((method, index) => {
    const amount = index === methods.length - 1 ? Number((total - assigned).toFixed(2)) : base;
    assigned = Number((assigned + amount).toFixed(2));
    output[method] = total > 0 ? String(amount) : "";
  });

  return output;
}

export function ProductSearch({
  active, scan, finishScan,
  products,
  cart,
  total,
  cartUnits = cart.reduce((sum, item) => sum + item.quantity, 0),
  isCatalogLoading = false,
  isSubmitting,
  onAddProduct,
  onUpdateQuantity,
  onUpdatePrice,
  onRemove,
  onClearCart,
  onCheckout,
}: ProductSearchProps) {
  const { data: categories = [], isError: categoriesError, isPending: categoriesLoading } = useProductCategories();
  const [search, setSearch] = useDraftField("search", "");
  const [showCreateModal, setShowCreateModal] = useDraftField("showCreateModal", false);
  const [createModalMode, setCreateModalMode] = useDraftField<CreateModalMode>("createModalMode", "custom");
  const [createForm, setCreateForm] = useDraftField<CreateProductInput>("createForm", () => buildProductTemplate(""));
  const [paymentMethod, setPaymentMethod] = useDraftField<PaymentMethod>("paymentMethod", "cash");
  const [transferInvoiceType, setTransferInvoiceType] = useDraftField<"consumer_final" | "fiscal_ticket">("transferInvoiceType", "fiscal_ticket");
  const [showInvoiceDialog, setShowInvoiceDialog] = useDraftField("showInvoiceDialog", false);
  const [discountPercent, setDiscountPercent] = useDraftField("discountPercent", "0");
  const [selectedMixedMethods, setSelectedMixedMethods] = useDraftField<SinglePaymentMethod[]>("selectedMixedMethods", [
    "cash",
    "debit_card",
  ]);
  const [mixedAmounts, setMixedAmounts] = useDraftField<Record<SinglePaymentMethod, string>>("mixedAmounts", () =>
    splitMixedAmounts(total, ["cash", "debit_card"]),
  );
  const [editingPriceProductId, setEditingPriceProductId] = useDraftField<string | null>("editingPriceProductId", null);
  const [quantityDrafts, setQuantityDrafts] = useDraftField<Record<string, string>>("quantityDrafts", {});
  const [isResolvingBarcode, setIsResolvingBarcode] = useState(false);
  const [remoteSearch, setRemoteSearch] = useState<{ query: string; products: Product[]; offline: boolean } | null>(null);
  const [searchFailure, setSearchFailure] = useState("");
  const [scanOffline, setScanOffline] = useState(false);

  useEffect(() => {
    const query = search.trim();
    if (!query) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void getProductsPage({ page: 1, limit: 50, search: query }, controller.signal)
        .then((result) => { setSearchFailure(""); setRemoteSearch({ query, products: result.items, offline: result.offline }); })
        .catch(() => { if (!controller.signal.aborted) { setRemoteSearch(null); setSearchFailure(query); } });
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [search]);

  const barcodeInputRef = useRef<HTMLInputElement | null>(null);
  const processingScan = useRef(false);
  const [pendingAdds, setPendingAdds] = useState(0);
  const admin = useRole() === "admin";
  const createProduct = useCreateProduct();

  useEffect(() => {
    if (!active) return;
    const frame = window.requestAnimationFrame(() => {
      barcodeInputRef.current?.focus();
    });

    return () => window.cancelAnimationFrame(frame);
  }, [active]);

  const focusScannerInput = useCallback(() => {
    window.requestAnimationFrame(() => {
      barcodeInputRef.current?.focus();
    });
  }, []);

  const openCreateFromScanModal = useCallback((barcodeValue: string) => {
    setCreateModalMode("scanned");
    setCreateForm(buildProductTemplate(barcodeValue));
    setShowCreateModal(true);
  }, [setCreateForm, setCreateModalMode, setShowCreateModal]);

  const openCustomItemModal = useCallback(() => {
    setCreateModalMode("custom");
    setCreateForm(buildProductTemplate(""));
    setShowCreateModal(true);
  }, [setCreateForm, setCreateModalMode, setShowCreateModal]);

  const handleAddProduct = useCallback(
    async (product: Product) => {
      setPendingAdds(count => count + 1);
      try {
        const added = await onAddProduct(product);
        setSearch("");
        focusScannerInput();
        return added;
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "No se pudo abrir la caja automáticamente.";
        toast.error(message);
        focusScannerInput();
        return false;
      } finally {
        setPendingAdds(count => count - 1);
      }
    },
    [focusScannerInput, onAddProduct, setSearch],
  );

  const processConfirmedBarcode = useCallback(
    async (detectedValue: string, source: ScanSource) => {
      const normalized = normalizeBarcode(detectedValue);

      if (!normalized) {
        return;
      }

      focusScannerInput();

      setIsResolvingBarcode(true);
      let matched: Product | null;
      try {
        const result = await resolveScannedProduct(normalized, products);
        matched = result.product;
        setScanOffline(result.offline);
        if (result.offline && !matched) {
          toast.error("No se pudo consultar el código y no está en la copia local. Intentá de nuevo al recuperar la conexión.");
          return;
        }
        if (result.offline) toast.warning("Sin conexión al catálogo: se usa el stock guardado en este dispositivo, que puede estar desactualizado.");
      } catch {
        toast.error("No se pudo consultar el producto. Intentá de nuevo.");
        return;
      } finally {
        setIsResolvingBarcode(false);
      }

      if (!matched) {
        openCreateFromScanModal(normalized);
        toast.error(`No se encontró un producto para ${normalized}. Crealo desde el modal.`);
        return;
      }

      const added = await handleAddProduct(matched);

      if (!added) {
        return;
      }

      toast.success(
        `Agregado al carrito: ${matched.name} (${source === "usb" ? "lector USB" : "manual"})`,
      );
    },
    [focusScannerInput, handleAddProduct, openCreateFromScanModal, products],
  );

  useEffect(() => {
    if (!scan || processingScan.current || isSubmitting || showInvoiceDialog || showCreateModal) return;
    const frame = window.requestAnimationFrame(() => {
      processingScan.current = true;
      void processConfirmedBarcode(scan, "usb").finally(() => {
        processingScan.current = false;
        finishScan();
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [finishScan, scan, processConfirmedBarcode, isSubmitting, showCreateModal, showInvoiceDialog]);


  const visibleProducts = useMemo(() => {
    const query = normalizeSearchText(search);

    if (!query) {
      return [];
    }

    if (remoteSearch?.query === search.trim()) return remoteSearch.products;

    return [];
  }, [search, remoteSearch]);

  const mixedBreakdown = useMemo(
    () =>
      selectedMixedMethods
        .map((method) => ({
          method,
          amount: Number(mixedAmounts[method] ?? 0),
        }))
        .filter((entry) => entry.amount > 0),
    [mixedAmounts, selectedMixedMethods],
  );

  const mixedTotal = useMemo(
    () => Number(mixedBreakdown.reduce((sum, entry) => sum + entry.amount, 0).toFixed(2)),
    [mixedBreakdown],
  );

  const effectiveDiscountPercent = useMemo(() => {
    const parsed = Number(discountPercent);

    if (!Number.isFinite(parsed)) {
      return 0;
    }

    return Number(Math.min(100, Math.max(0, parsed)).toFixed(2));
  }, [discountPercent]);

  const discountAmount = useMemo(
    () => Number(((total * effectiveDiscountPercent) / 100).toFixed(2)),
    [effectiveDiscountPercent, total],
  );

  const totalToPay = useMemo(
    () => Number(Math.max(total - discountAmount, 0).toFixed(2)),
    [discountAmount, total],
  );

  const canCheckout =
    pendingAdds === 0 &&
    cart.length > 0 &&
    cartUnits <= MAX_SALE_UNITS &&
    (paymentMethod !== "mixed" ||
      (mixedBreakdown.length >= 2 && Math.abs(mixedTotal - totalToPay) < 0.01));

  const handleMixedMethodToggle = (method: SinglePaymentMethod) => {
    if (selectedMixedMethods.includes(method) && selectedMixedMethods.length <= 2) return;
    const next = selectedMixedMethods.includes(method)
      ? selectedMixedMethods.filter(value => value !== method)
      : [...selectedMixedMethods, method];
    setSelectedMixedMethods(next);
    setMixedAmounts(splitMixedAmounts(totalToPay, next));
  };

  const handlePaymentMethodSelect = (method: PaymentMethod) => {
    setPaymentMethod(method);

    if (method === "mixed") {
      setMixedAmounts(splitMixedAmounts(totalToPay, selectedMixedMethods));
    }
  };

  const handleDiscountChange = (value: string) => {
    if (value === "") {
      setDiscountPercent("");
      return;
    }

    const parsed = Number(value);

    if (!Number.isFinite(parsed)) {
      return;
    }

    setDiscountPercent(String(Math.min(100, Math.max(0, parsed))));
  };

  const handleCreateFromScan = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();

      try {
        const created = await createProduct.mutateAsync(createForm);
        setShowCreateModal(false);
        const added = await handleAddProduct(created);
        if (!added) {
          return;
        }
        toast.success(`Creado y agregado: ${created.name}`);
      } catch {
        toast.error("No se pudo crear el producto");
      }
    },
    [createForm, createProduct, handleAddProduct, setShowCreateModal],
  );

  const submitCheckout = async (invoice?: SaleInvoiceSelection) => {
    if (!canCheckout) {
      toast.error(
        paymentMethod === "mixed"
          ? "El pago mixto necesita al menos dos medios y debe coincidir con el total"
          : "Agregá productos antes de completar la venta",
      );
      return false;
    }

    return onCheckout({
      ...invoice,
      paymentMethod,
      invoiceType: paymentMethod === "transfer" ? transferInvoiceType : undefined,
      paymentBreakdown: paymentMethod === "mixed" ? mixedBreakdown : undefined,
      discountPercentage: effectiveDiscountPercent,
      printRequested: true,
    });
  };

  const closeCreateModal = () => {
    setShowCreateModal(false);
    focusScannerInput();
  };

  if (!active) return null;

  return (
    <>
      <fieldset disabled={isSubmitting} hidden={showInvoiceDialog || showCreateModal} className="min-w-0">
        <div className="mb-4 flex justify-end">
          
        </div>
          <Input
            ref={barcodeInputRef}
            data-barcode-scanner="true"
            readOnly
            aria-hidden="true"
            tabIndex={-1}
            value=""
            className="pointer-events-none absolute h-0 w-0 opacity-0"
          />

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(340px,36%)] xl:items-start">
            <div className="space-y-4">
          <div className="space-y-3 rounded-3xl border border-[var(--border)] bg-white p-4 shadow-[var(--shadow-sm)] sm:p-5">
            <div className="flex flex-col gap-3 lg:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--primary-strong)]" />
                <Input
                  aria-label="Buscar por nombre o código de barras"
                  placeholder="Nombre o código de barras"
                  className="h-14 rounded-2xl pl-12 text-base shadow-none"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter") {
                      return;
                    }

                    event.preventDefault();
                    const query = search.trim();

                    if (query.length < 4) {
                      return;
                    }

                    if (visibleProducts.length === 1) {
                      void handleAddProduct(visibleProducts[0]);
                    } else if (query) {
                      void processConfirmedBarcode(query, "manual");
                    }
                  }}
                />
              </div>

              <Button variant="warning" className="h-14 rounded-2xl px-5" onClick={openCustomItemModal}>
                <PackagePlus className="h-4 w-4" />
                Agregar ítem
              </Button>
            </div>

            {isCatalogLoading || isResolvingBarcode ? (
              <div className="flex items-center gap-2 px-2 text-sm text-[var(--muted)]" role="status">
                <Spinner size="sm" className="text-[var(--primary-strong)]" />
                {isResolvingBarcode ? "Buscando el código en el catálogo…" : "Actualizando la copia del catálogo en segundo plano…"}
              </div>
            ) : null}
            {scanOffline || (remoteSearch?.query === search.trim() && remoteSearch.offline) ? (
              <p className="px-2 text-sm text-[var(--danger)]" role="status">Se usa la copia local: el stock puede estar desactualizado.</p>
            ) : null}

            {search.trim() ? (
              <div className="rounded-2xl border border-[var(--border)] bg-white p-2 shadow-[var(--shadow-sm)]">
                <div className="mb-2 flex justify-end">
                  
                </div>
                {visibleProducts.length ? (
                  <div className="space-y-2 max-h-[min(60vh,28rem)] overflow-y-auto overscroll-contain pr-1">
                    {visibleProducts.map((product) => (
                      <button
                        type="button"
                        key={product.id}
                        onClick={() => {
                          void handleAddProduct(product);
                        }}
                        className="flex min-h-14 w-full items-center justify-between gap-4 rounded-xl px-4 py-3 text-left transition hover:bg-[var(--primary-soft)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:bg-transparent"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[var(--foreground)]">
                            {product.name}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
                            <span>{product.barcode ? `Código ${product.barcode}` : "Ítem manual"}</span>
                            {product.alternateBarcodes?.length ? (
                              <span>
                                +{product.alternateBarcodes.length} {product.alternateBarcodes.length === 1 ? "código de barras" : "códigos de barras"}
                              </span>
                            ) : null}
                            <span aria-hidden="true">·</span>
                            <span
                              className={cn(
                                "font-semibold",
                                product.stock <= 0
                                  ? "text-[var(--danger)]"
                                  : product.stock <= (product.minimumStock ?? 0)
                                    ? "text-[#a96c08]"
                                    : "text-[var(--success)]",
                              )}
                            >
                              {product.stock <= 0 ? "Sin stock" : `Stock ${product.stock}`}
                            </span>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-3">
                          <span className="text-sm font-semibold text-[var(--primary-strong)]">
                            {formatCurrency(product.price)}
                          </span>
                          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--primary-soft)] text-[var(--primary-strong)]">
                            <Plus className="h-4 w-4" />
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                ) : searchFailure === search.trim() ? (
                  <div className="px-4 py-3 text-sm text-[var(--danger)]">No se pudo buscar el producto. Intentá de nuevo.</div>
                ) : remoteSearch?.query !== search.trim() || isResolvingBarcode ? (
                  <div className="px-4 py-3 text-sm text-[var(--muted)]">Buscando productos…</div>
                ) : (
                  <div className="rounded-[18px] border border-dashed border-[var(--border)] bg-[var(--background)] px-4 py-3 text-sm text-[var(--muted)]">
                    No se encontraron productos. Usá <span className="font-semibold text-[var(--foreground)]">Agregar ítem</span> para crear uno sin código de barras.
                  </div>
                )}
              </div>
            ) : null}
          </div>

            <section className="rounded-3xl border border-[var(--border)] bg-white p-4 shadow-[var(--shadow-sm)] sm:p-5" aria-labelledby="current-sale-title">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--roasted-peach)] text-[var(--primary-strong)]">
                    <ShoppingBag className="h-5 w-5" />
                  </span>
                  <div>
                  <h2 id="current-sale-title" className="text-lg font-semibold text-[var(--foreground)]">
                    Productos de la venta
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--muted)]">
                    Productos agregados por lector, búsqueda o carga manual.
                  </p>
                  </div>
                </div>
                {cart.length ? (
                  <Button variant="ghost" size="sm" className="text-[var(--danger)] hover:bg-[#fff1f0]" onClick={onClearCart}>
                    <Trash2 className="h-4 w-4" />
                    Limpiar todo
                  </Button>
                ) : null}
              </div>

              <div className="mt-4 hidden grid-cols-[minmax(0,1fr)_10rem_minmax(72px,0.45fr)_minmax(72px,0.45fr)_40px] gap-2 rounded-lg bg-[var(--background)] px-3 py-2 text-xs font-bold uppercase tracking-wide text-[var(--secondary)] md:grid">
                <span>Producto</span>
                <span className="text-center">Cant.</span>
                <span className="text-right">Precio</span>
                <span className="text-right">Total</span>
                <span className="sr-only">Acciones</span>
              </div>

              <div className="mt-3 space-y-3">
                {cart.map((item) => (
                  <div
                    key={item.product.id}
                    className="cursor-pointer rounded-2xl border border-[var(--border)] bg-white px-3 py-4 transition hover:border-[var(--primary)] hover:bg-[var(--background)]"
                    onClick={() => setEditingPriceProductId(item.product.id)}
                  >
                    <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_10rem_minmax(72px,0.45fr)_minmax(72px,0.45fr)_40px] md:items-center">
                      <button
                        type="button"
                        className="min-w-0 cursor-pointer text-left"
                        onClick={() => setEditingPriceProductId(item.product.id)}
                      >
                        <p title={item.product.name} className="line-clamp-2 whitespace-normal [overflow-wrap:anywhere] text-sm font-semibold text-[var(--foreground)]">
                          {item.product.name}
                        </p>
                        {item.quantity > item.product.stock && (
                          <span className="text-xs font-semibold text-amber-800">
                            Stock registrado: {item.product.stock}
                          </span>
                        )}
                        <p className="mt-1 text-xs text-[var(--muted)]">
                          {item.product.barcode ? `Código ${item.product.barcode}` : "Ítem manual"}
                        </p>
                      </button>

                      <div className="flex items-center justify-start gap-2 md:justify-center">
                        <div className="flex items-center gap-1 rounded-xl border border-[var(--border)] bg-white p-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-10 w-10 rounded-lg"
                            onClick={(event) => {
                              event.stopPropagation();
                              onUpdateQuantity(item.product.id, Math.max(1, item.quantity - 1));
                            }}
                          >
                            <Minus className="h-4 w-4" />
                          </Button>
                          <Input
                            type="number"
                            inputMode="numeric"
                            min={1}
                            step={1}
                            value={quantityDrafts[item.product.id] ?? String(item.quantity)}
                            onChange={(event) => setQuantityDrafts((current) => ({
                              ...current,
                              [item.product.id]: event.target.value,
                            }))}
                            onBlur={(event) => {
                              const parsed = Number.parseInt(event.currentTarget.value, 10);
                              if (Number.isInteger(parsed) && parsed > 0) {
                                onUpdateQuantity(item.product.id, parsed);
                              }
                              setQuantityDrafts((current) => {
                                const next = { ...current };
                                delete next[item.product.id];
                                return next;
                              });
                            }}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") event.currentTarget.blur();
                            }}
                            onClick={(event) => event.stopPropagation()}
                            onFocus={(event) => event.currentTarget.select()}
                            className="quantity-input h-9 w-12 border-0 bg-transparent p-0 text-center text-sm font-semibold shadow-none focus-visible:ring-0"
                            aria-label={`Cantidad de ${item.product.name}`}
                          />
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-10 w-10 rounded-lg"
                            onClick={(event) => {
                              event.stopPropagation();
                              onUpdateQuantity(item.product.id, item.quantity + 1);
                            }}
                          >
                            <Plus className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-sm md:h-10 md:text-right">
                        <span className="text-[var(--muted)] md:hidden">Precio</span>
                        {editingPriceProductId === item.product.id ? (
                          <div className="relative w-full">
                            <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-medium leading-none text-[var(--muted)]">
                              $
                            </span>
                            <Input
                              type="text"
                              inputMode="decimal"
                              value={item.price}
                              onChange={(event) => onUpdatePrice(item.product.id, event.target.value)}
                              onBlur={() => setEditingPriceProductId(null)}
                              onClick={(event) => event.stopPropagation()}
                              onFocus={(event) => event.currentTarget.select()}
                              autoFocus
                              className="h-10 w-full rounded-xl bg-white pl-7 pr-2 text-right font-semibold tabular-nums"
                              aria-label={`Precio de venta para ${item.product.name}`}
                            />
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setEditingPriceProductId(item.product.id)}
                            className="cursor-pointer font-medium text-[var(--foreground)] md:ml-auto md:h-10 md:px-1"
                          >
                            {formatCurrency(item.price)}
                          </button>
                        )}
                      </div>

                      <div className="flex items-center justify-between text-sm md:block md:text-right">
                        <span className="text-[var(--muted)] md:hidden">Total</span>
                        <span className="font-bold text-[var(--primary-strong)]">
                          {formatCurrency(item.price * item.quantity)}
                        </span>
                      </div>

                      <div className="flex justify-end">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-10 w-10 text-[var(--muted)] hover:bg-[#fff1f0] hover:text-[var(--danger)]"
                          onClick={(event) => {
                            event.stopPropagation();
                            onRemove(item.product.id);
                          }}
                          aria-label={`Eliminar ${item.product.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}

                {!cart.length ? (
                  <div className="flex min-h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--background)] p-6 text-center">
                    <span className="flex h-14 w-14 items-center justify-center rounded-xl bg-[var(--cream)] text-[var(--primary-strong)]">
                      <ScanLine className="h-7 w-7" />
                    </span>
                    <p className="mt-5 text-base font-semibold text-[var(--foreground)]">
                      Listo para escanear
                    </p>
                    <p className="mt-2 max-w-xs text-sm leading-6 text-[var(--muted)]">
                      Usá el lector o buscá un producto por nombre o código de barras.
                    </p>
                  </div>
                ) : null}
              </div>
            </section>
            </div>

            <aside className="flex flex-col gap-3 rounded-3xl border border-[var(--border)] bg-white p-3 shadow-[var(--shadow-sm)] xl:sticky xl:top-[116px]" aria-labelledby="payment-summary-title">
              <div className="space-y-3">
              <div className="rounded-2xl bg-[var(--success)] p-4 text-white">
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15 text-white">
                        <ReceiptText className="h-4 w-4" />
                      </span>
                      <p id="payment-summary-title" className="text-base font-bold">
                        Resumen de pago
                      </p>
                    </div>
                    <Tooltip content="Cantidad total de unidades agregadas a la venta actual."><span className="shrink-0 rounded-full bg-[var(--cream)] px-2.5 py-1 text-xs font-bold text-[var(--primary-strong)]">
                      {cartUnits} {cartUnits === 1 ? "unidad" : "unidades"}
                    </span></Tooltip>
                  </div>
                  <div className="mt-3 flex items-end justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-white/85">
                        Total a cobrar
                      </p>
                      <p className="mt-0.5 text-3xl font-bold tracking-tight tabular-nums sm:text-4xl">
                        {formatCurrency(totalToPay)}
                      </p>
                    </div>
                    <div className="pb-1 text-right text-xs text-white/85">
                      <p>Subtotal {formatCurrency(total)}</p>
                      {effectiveDiscountPercent > 0 ? (
                        <p className="mt-0.5 font-semibold text-[var(--cream)]">
                          -{formatCurrency(discountAmount)}
                        </p>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-2 rounded-2xl border border-[var(--border)] p-3">
                <Label className="text-sm font-semibold">Medio de pago</Label>
                <div className="grid grid-cols-2 gap-2">
                  {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((method) => {
                    const MethodIcon = PAYMENT_METHOD_ICONS[method];
                    const active = paymentMethod === method;

                    return (
                      <button
                        type="button"
                        key={method}
                        aria-pressed={active}
                        title={PAYMENT_METHOD_LABELS[method]}
                        onClick={() => handlePaymentMethodSelect(method)}
                        className={cn(
                          "relative flex min-h-11 min-w-0 items-center justify-start gap-1.5 rounded-xl border px-2 py-2 text-left text-sm sm:gap-2 sm:px-3 font-semibold transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--ring)]",
                          active
                            ? "border-[var(--primary-strong)] bg-[var(--primary-strong)] pr-7 text-white max-[360px]:pr-2"
                            : "border-[var(--border-strong)] bg-white text-[var(--foreground)] hover:border-[var(--primary)] hover:bg-[var(--background)]",
                        )}
                      >
                        <MethodIcon className="h-4 w-4 shrink-0" />
                        <span className="min-w-0 leading-tight [overflow-wrap:anywhere] max-[360px]:text-xs">{PAYMENT_METHOD_LABELS[method]}</span>
                        {active ? <CircleCheck className="absolute right-2 h-3.5 w-3.5 text-[var(--cream)] max-[360px]:hidden" /> : null}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-[minmax(84px,0.55fr)_minmax(0,1fr)] gap-2 rounded-2xl border border-[var(--border)] bg-[var(--background)] p-3">
                <div className="space-y-1.5">
                  <Label htmlFor="sale-discount">Descuento</Label>
                  <div className="relative">
                  <Input
                    id="sale-discount"
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={discountPercent}
                    onChange={(event) => handleDiscountChange(event.target.value)}
                    onBlur={() => setDiscountPercent(String(effectiveDiscountPercent))}
                    className="h-11 pr-8"
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-[var(--muted)]">
                    %
                  </span>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={paymentMethod === "transfer" ? "transfer-invoice-type" : undefined}>Comprobante</Label>
                  {paymentMethod === "transfer" ? (
                    <Select id="transfer-invoice-type" value={transferInvoiceType} onChange={(event) => setTransferInvoiceType(event.target.value as "consumer_final" | "fiscal_ticket")}>
                      <option value="consumer_final">Ticket interno</option>
                      <option value="fiscal_ticket">Ticket ARCA</option>
                    </Select>
                  ) : (
                    <p className="flex min-h-11 items-center text-sm" aria-live="polite">
                      {paymentMethod === "cash" ? "Ticket interno" : "Factura por ARCA"}
                    </p>
                  )}
                </div>
              </div>

              {paymentMethod === "mixed" ? (
                <div className="space-y-4 rounded-[24px] border border-[var(--border)] bg-[var(--background)] p-4">
                  <div className="space-y-2">
                    <Label>Medios en este pago mixto</Label>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {SINGLE_METHODS.map((method) => {
                        const active = selectedMixedMethods.includes(method);

                        return (
                          <Button
                            key={method}
                            variant={active ? "default" : "outline"}
                            onClick={() => handleMixedMethodToggle(method)}
                            className="justify-center"
                          >
                            {PAYMENT_METHOD_LABELS[method]}
                          </Button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    {selectedMixedMethods.map((method) => (
                      <div key={method} className="space-y-2">
                        <Label htmlFor={`mixed-${method}`}>{PAYMENT_METHOD_LABELS[method]}</Label>
                        <Input
                          id={`mixed-${method}`}
                          type="number"
                          min="0"
                          step="0.01"
                          value={mixedAmounts[method]}
                          onChange={(event) =>
                            setMixedAmounts((previous) => ({
                              ...previous,
                              [method]: event.target.value,
                            }))
                          }
                        />
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center justify-between text-sm">
                    <span className="text-[var(--muted)]">Asignado</span>
                    <span
                      className={
                        Math.abs(mixedTotal - totalToPay) < 0.01
                          ? "font-semibold text-[var(--primary-strong)]"
                          : "font-semibold text-[var(--danger)]"
                      }
                    >
                      {formatCurrency(mixedTotal)} de {formatCurrency(totalToPay)}
                    </span>
                  </div>
                </div>
              ) : null}
              </div>

              <div className="shrink-0 border-t border-[var(--border)] pt-3">
                <Button
                  variant="success"
                  className="h-14 w-full text-base font-bold disabled:bg-[var(--eucalyptus-soft)] disabled:text-[var(--success)] disabled:opacity-100"
                  disabled={!canCheckout || isSubmitting || !!scan || isResolvingBarcode}
                  onClick={() => {
                    if (paymentMethod === "cash" || (paymentMethod === "transfer" && transferInvoiceType === "consumer_final")) void submitCheckout();
                    else setShowInvoiceDialog(true);
                  }}
                >
                  {isSubmitting ? <Spinner size="sm" /> : <CircleCheck className="h-5 w-5" />}
                  {isSubmitting ? "Completando venta..." : `Cobrar ${formatCurrency(totalToPay)}`}
                </Button>
              </div>
            </aside>
          </div>
      </fieldset>

      {showInvoiceDialog && (
        <InvoiceCheckoutDialog
          total={totalToPay}
          onClose={() => setShowInvoiceDialog(false)}
          onConfirm={submitCheckout}
        />
      )}

      {showCreateModal ? (
        <PosFormPanel label="Agregar producto" onClose={closeCreateModal}>
          <ModalPanel className="max-w-2xl p-3 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--muted)]">
                  {createModalMode === "scanned" ? "Resultado del escaneo" : "Creación manual"}
                </p>
                <h3 className="mt-2 text-2xl font-semibold text-[var(--foreground)]">
                  {createModalMode === "scanned" ? "Producto no encontrado" : "Crear producto manual"}
                </h3>
                <p className="mt-2 text-sm text-[var(--muted)]">
                  {createModalMode === "scanned"
                    ? "Creá el producto para este código y agregalo al carrito de inmediato."
                    : "Creá un ítem manual aunque no tenga código de barras."}
                </p>
              </div>
              <Badge
                variant="outline"
                tooltip={createModalMode === "scanned" ? "Código de barras detectado por el lector." : "El producto puede crearse sin código de barras."}
              >
                {createModalMode === "scanned"
                  ? createForm.barcode || "Sin código"
                  : "No requiere código"}
              </Badge>
            </div>

            <form className="mt-6 grid gap-4 md:grid-cols-2" onSubmit={handleCreateFromScan}>
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="modal-name">Nombre</Label>
                <Input
                  id="modal-name"
                  required
                  value={createForm.name}
                  onChange={(event) =>
                    setCreateForm((previous) => ({ ...previous, name: event.target.value }))
                  }
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="modal-barcode">Código de barras</Label>
                <Input
                  id="modal-barcode"
                  placeholder="Opcional"
                  value={createForm.barcode ?? ""}
                  onChange={(event) =>
                    setCreateForm((previous) => ({ ...previous, barcode: event.target.value }))
                  }
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="modal-category">Categoría</Label>
                <Select
                  id="modal-category"
                  required
                  disabled={categoriesLoading || categoriesError}
                  value={createForm.category}
                  onChange={(event) =>
                    setCreateForm((previous) => ({ ...previous, category: event.target.value }))
                  }
                >
                <option value="" disabled>{categoriesLoading ? "Cargando categorías…" : "Seleccioná una categoría"}</option>
                {categories.filter((category) => category.active || category.name === createForm.category).map((category) => (
                  <option key={category._id} value={category.name}>{category.name}</option>
                ))}
                </Select>
              {categoriesError ? <p role="alert">No se pudieron cargar las categorías.</p> : null}
              </div>

              <div className="space-y-2">
                {admin ? <>
                <Label htmlFor="modal-margin">Ganancia sobre costo (%)</Label>
                <Input
                  id="modal-margin"
                  type="number"
                  min="-100"
                  step="1"
                  required
                  value={createForm.profitPercentage}
                  onChange={(event) =>
                    setCreateForm((previous) => ({
                      ...previous,
                      profitPercentage: Number(event.target.value),
                      price: Number((previous.cost * (1 + Number(event.target.value) / 100)).toFixed(2)),
                    }))
                  }
                />
                <p className="text-sm text-[var(--muted)]">Precio calculado: {formatCurrency(Number((createForm.cost * (1 + createForm.profitPercentage / 100)).toFixed(2)))}</p>
                </> : <><Label htmlFor="modal-price">Precio de venta</Label><Input id="modal-price" type="number" min="0" step="0.01" required value={createForm.price} onChange={e => setCreateForm({ ...createForm, price: Number(e.target.value) })} /></>}
              </div>

              <div className="space-y-2">
                <Label htmlFor="modal-cost">Costo</Label>
                <Input
                  id="modal-cost"
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={createForm.cost}
                  onChange={(event) =>
                    setCreateForm((previous) => ({
                      ...previous,
                      cost: Number(event.target.value),
                      price: !admin ? previous.price : Number((Number(event.target.value) * (1 + previous.profitPercentage / 100)).toFixed(2)),
                    }))
                  }
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="modal-stock">Stock</Label>
                <Input
                  id="modal-stock"
                  type="number"
                  min="0"
                  required
                  value={createForm.stock}
                  onChange={(event) =>
                    setCreateForm((previous) => ({
                      ...previous,
                      stock: Number(event.target.value),
                    }))
                  }
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="modal-minimum-stock">Stock mínimo</Label>
                <Input
                  id="modal-minimum-stock"
                  type="number"
                  min="0"
                  value={createForm.minimumStock}
                  onChange={(event) =>
                    setCreateForm((previous) => ({
                      ...previous,
                      minimumStock: Number(event.target.value),
                    }))
                  }
                />
              </div>

              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="modal-supplier">Proveedor (opcional)</Label>
                <SupplierSelect
                  id="modal-supplier"
                  supplierId={createForm.supplierId}
                  supplier={createForm.supplier}
                  onChange={(supplier) => setCreateForm((previous) => ({ ...previous, ...supplier }))}
                />
              </div>

              <div className="md:col-span-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  onClick={closeCreateModal}
                >
                  Cancelar
                </Button>
                <Button type="submit" disabled={createProduct.isPending || categoriesLoading || categoriesError}>
                  {createProduct.isPending ? <Spinner size="sm" /> : null}
                  {createProduct.isPending ? "Guardando..." : "Guardar y agregar"}
                </Button>
              </div>
            </form>
          </ModalPanel>
        </PosFormPanel>
      ) : null}
    </>
  );
}
