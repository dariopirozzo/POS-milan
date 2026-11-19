"use client";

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
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip } from "@/components/ui/tooltip";
import {
  type CartItem,
  type CreateProductInput,
  type InvoiceType,
  type PaymentAllocation,
  type PaymentMethod,
  type Product,
  type SinglePaymentMethod,
} from "@/lib/api";
import { getProductByBarcode } from "@/lib/api/products";
import { useCreateProduct } from "@/lib/hooks/use-products";
import { cn, formatCurrency, matchesSearchTokens, normalizeSearchText } from "@/lib/utils";
import { useStore } from "@/store/useStore";

type ProductSearchProps = {
  products: Product[];
  cart: CartItem[];
  total: number;
  cartUnits?: number;
  isCatalogLoading?: boolean;
  isSubmitting?: boolean;
  onAddProduct: (product: Product) => Promise<void> | void;
  onUpdateQuantity: (productId: string, quantity: number) => void;
  onUpdatePrice: (productId: string, price: string) => void;
  onRemove: (productId: string) => void;
  onClearCart: () => void;
  onCheckout: (payload: {
    invoiceType: InvoiceType;
    paymentMethod: PaymentMethod;
    paymentBreakdown?: PaymentAllocation[];
    discountPercentage?: number;
    printRequested?: boolean;
  }) => Promise<void>;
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
    stock: 0,
    category: "general",
    supplier: "",
    minimumStock: 10,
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
  const [search, setSearch] = useState("");
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createModalMode, setCreateModalMode] = useState<CreateModalMode>("custom");
  const [createForm, setCreateForm] = useState<CreateProductInput>(() => buildProductTemplate(""));
  const [invoiceType, setInvoiceType] = useState<InvoiceType>("consumer_final");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [discountPercent, setDiscountPercent] = useState("0");
  const [selectedMixedMethods, setSelectedMixedMethods] = useState<SinglePaymentMethod[]>([
    "cash",
    "debit_card",
  ]);
  const [mixedAmounts, setMixedAmounts] = useState<Record<SinglePaymentMethod, string>>(() =>
    splitMixedAmounts(total, ["cash", "debit_card"]),
  );
  const [editingPriceProductId, setEditingPriceProductId] = useState<string | null>(null);
  const [isResolvingBarcode, setIsResolvingBarcode] = useState(false);

  const barcodeInputRef = useRef<HTMLInputElement | null>(null);
  const lastHandledRef = useRef<{ value: string; at: number } | null>(null);

  const createProduct = useCreateProduct();
  const pendingBarcodeScan = useStore((state) => state.pendingBarcodeScan);
  const clearPendingBarcodeScan = useStore((state) => state.clearPendingBarcodeScan);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      barcodeInputRef.current?.focus();
    });

    return () => window.cancelAnimationFrame(frame);
  }, []);

  const focusScannerInput = useCallback(() => {
    window.requestAnimationFrame(() => {
      barcodeInputRef.current?.focus();
    });
  }, []);

  const openCreateFromScanModal = useCallback((barcodeValue: string) => {
    setCreateModalMode("scanned");
    setCreateForm(buildProductTemplate(barcodeValue));
    setShowCreateModal(true);
  }, []);

  const openCustomItemModal = useCallback(() => {
    setCreateModalMode("custom");
    setCreateForm(buildProductTemplate(""));
    setShowCreateModal(true);
  }, []);

  const handleAddProduct = useCallback(
    async (product: Product) => {
      try {
        await onAddProduct(product);
        setSearch("");
        focusScannerInput();
        return true;
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "No se pudo abrir la caja automáticamente.";
        toast.error(message);
        focusScannerInput();
        return false;
      }
    },
    [focusScannerInput, onAddProduct],
  );

  const processConfirmedBarcode = useCallback(
    async (detectedValue: string, source: ScanSource) => {
      const normalized = normalizeBarcode(detectedValue);

      if (!normalized) {
        return;
      }

      const now = Date.now();
      const last = lastHandledRef.current;

      if (last && last.value === normalized && now - last.at < 1200) {
        return;
      }

      lastHandledRef.current = { value: normalized, at: now };
      focusScannerInput();

      const cachedMatch = products.find(
        (product) => product.barcode && normalizeBarcode(product.barcode) === normalized,
      );

      setIsResolvingBarcode(true);
      const matched = cachedMatch ?? (await getProductByBarcode(normalized).catch(() => null));
      setIsResolvingBarcode(false);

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
    if (!pendingBarcodeScan || isCatalogLoading || isResolvingBarcode) {
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      void processConfirmedBarcode(pendingBarcodeScan.code, "usb");
      clearPendingBarcodeScan(pendingBarcodeScan.id);
    });

    return () => window.cancelAnimationFrame(frame);
  }, [clearPendingBarcodeScan, isCatalogLoading, isResolvingBarcode, pendingBarcodeScan, processConfirmedBarcode]);

  const visibleProducts = useMemo(() => {
    const query = normalizeSearchText(search);

    if (!query) {
      return [];
    }

    return products
      .filter((product) => {
        return matchesSearchTokens(query, product.name, product.barcode ?? "");
      })
      .slice(0, 6);
  }, [products, search]);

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
    cart.length > 0 &&
    cartUnits <= 100 &&
    (paymentMethod !== "mixed" ||
      (selectedMixedMethods.length >= 2 && Math.abs(mixedTotal - total) < 0.01));

  const handleMixedMethodToggle = (method: SinglePaymentMethod) => {
    setSelectedMixedMethods((current) => {
      const next = current.includes(method)
        ? current.length <= 2
          ? current
          : current.filter((value) => value !== method)
        : [...current, method];

      if (next !== current) {
        setMixedAmounts(splitMixedAmounts(total, next));
      }

      return next;
    });
  };

  const handlePaymentMethodSelect = (method: PaymentMethod) => {
    setPaymentMethod(method);

    if (method === "mixed") {
      setMixedAmounts(splitMixedAmounts(total, selectedMixedMethods));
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
    [createForm, createProduct, handleAddProduct],
  );

  const handleCheckout = async () => {
    if (!canCheckout) {
      toast.error(
        paymentMethod === "mixed"
          ? "El pago mixto necesita al menos dos medios y debe coincidir con el total"
          : "Agregá productos antes de completar la venta",
      );
      return;
    }

    await onCheckout({
      invoiceType,
      paymentMethod,
      paymentBreakdown: paymentMethod === "mixed" ? mixedBreakdown : undefined,
      discountPercentage: effectiveDiscountPercent,
      printRequested: true,
    });

    setInvoiceType("consumer_final");
    setPaymentMethod("cash");
    setDiscountPercent("0");
    setSelectedMixedMethods(["cash", "debit_card"]);
    setMixedAmounts(splitMixedAmounts(0, ["cash", "debit_card"]));
    setSearch("");
    focusScannerInput();
  };

  return (
    <>
      <Card className="border-0 bg-transparent shadow-none ring-0">
        <CardContent className="space-y-4 px-0 pb-0">
          <Input
            ref={barcodeInputRef}
            readOnly
            aria-hidden="true"
            tabIndex={-1}
            value=""
            className="pointer-events-none absolute h-0 w-0 opacity-0"
          />

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_440px] xl:items-start">
            <div className="space-y-4">
          <div className="space-y-3 rounded-3xl border border-white/80 bg-white/90 p-4 shadow-[var(--shadow-lg)] ring-1 ring-[var(--border)]/70 backdrop-blur-xl sm:p-5">
            <div className="flex flex-col gap-3 lg:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--primary-strong)]" />
                <Input
                  placeholder="Buscar productos por nombre o escanear código..."
                  className="h-14 rounded-2xl border-[var(--border)] bg-[#f6faf9] pl-12 text-base shadow-none focus-visible:bg-white"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter") {
                      return;
                    }

                    event.preventDefault();
                    const query = search.trim();

                    // Evita falsos "no encontrado" cuando el lector USB inyecta teclas
                    // y el input solo llega a capturar una parte corta del código.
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

              <Button variant="outline" className="h-14 rounded-2xl px-5" onClick={openCustomItemModal}>
                <PackagePlus className="h-4 w-4" />
                Agregar ítem
              </Button>
            </div>

            {isCatalogLoading || isResolvingBarcode ? (
              <div className="flex items-center gap-2 px-2 text-sm text-[var(--muted)]" role="status">
                <Spinner size="sm" className="text-[var(--primary-strong)]" />
                {isResolvingBarcode ? "Buscando el código en el catálogo…" : "Preparando el catálogo para escanear…"}
              </div>
            ) : null}

            {search.trim() ? (
              <div className="rounded-2xl border border-[var(--border)] bg-white p-2 shadow-[var(--shadow-sm)]">
                {visibleProducts.length ? (
                  <div className="space-y-2">
                    {visibleProducts.map((product) => (
                      <button
                        type="button"
                        key={product.id}
                        disabled={product.stock <= 0}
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
                ) : isCatalogLoading || isResolvingBarcode ? (
                  <div className="px-4 py-3 text-sm text-[var(--muted)]">Buscando productos…</div>
                ) : (
                  <div className="rounded-[18px] border border-dashed border-[var(--border)] bg-[var(--background)] px-4 py-3 text-sm text-[var(--muted)]">
                    No se encontraron productos. Usá <span className="font-semibold text-[var(--foreground)]">Agregar ítem</span> para crear uno sin código de barras.
                  </div>
                )}
              </div>
            ) : null}
          </div>

            <section className="rounded-3xl border border-white/80 bg-white/90 p-4 shadow-[var(--shadow-lg)] ring-1 ring-[var(--border)]/70 backdrop-blur-xl sm:p-5" aria-labelledby="current-sale-title">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--peach-soft)] text-[var(--primary-strong)]">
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

              <div className="mt-4 hidden grid-cols-[minmax(0,1fr)_130px_150px_110px_44px] gap-3 px-3 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--muted)] md:grid">
                <span>Detalle del producto</span>
                <span className="text-center">Cant.</span>
                <span className="text-right">Precio</span>
                <span className="text-right">Total</span>
                <span className="sr-only">Acciones</span>
              </div>

              <div className="mt-3 space-y-3">
                {cart.map((item) => (
                  <div
                    key={item.product.id}
                    className="cursor-pointer rounded-2xl border border-[var(--border)] bg-[#fbfdfc] p-4 transition hover:border-[var(--primary)]/50 hover:bg-white hover:shadow-[var(--shadow-sm)]"
                    onClick={() => setEditingPriceProductId(item.product.id)}
                  >
                    <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_130px_150px_110px_44px] md:items-center">
                      <button
                        type="button"
                        className="min-w-0 cursor-pointer text-left"
                        onClick={() => setEditingPriceProductId(item.product.id)}
                      >
                        <p className="truncate text-sm font-semibold text-[var(--foreground)]">
                          {item.product.name}
                        </p>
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
                          <span className="w-7 text-center text-sm font-semibold text-[var(--foreground)]">
                            {item.quantity}
                          </span>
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
                          <div className="relative md:ml-auto md:w-[130px]">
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
                              className="h-10 w-full rounded-[16px] border-[var(--border)] bg-white pl-7 pr-3 text-right font-semibold tabular-nums"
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
                  <div className="flex min-h-[330px] flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-strong)] bg-[linear-gradient(145deg,#fbfdfc,#f1f8f6)] p-8 text-center">
                    <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white text-[var(--primary-strong)] shadow-[var(--shadow-sm)]">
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

            <aside className="flex flex-col gap-3 rounded-3xl border border-white/80 bg-white/92 p-3 shadow-[var(--shadow-lg)] ring-1 ring-[var(--border)]/70 backdrop-blur-xl xl:sticky xl:top-[116px]" aria-labelledby="payment-summary-title">
              <div className="space-y-3">
              <div className="relative overflow-hidden rounded-2xl bg-[linear-gradient(145deg,#f0f8f6,#e5f3ef)] p-3">
                <div className="pointer-events-none absolute -right-10 -top-14 h-36 w-36 rounded-full border-[26px] border-white/50" />
                <div className="relative">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-[var(--primary-strong)] shadow-[var(--shadow-sm)]">
                        <ReceiptText className="h-4 w-4" />
                      </span>
                      <p id="payment-summary-title" className="text-base font-semibold text-[var(--foreground)]">
                        Resumen de pago
                      </p>
                    </div>
                    <Tooltip content="Cantidad total de unidades agregadas a la venta actual."><span className="rounded-full bg-white/80 px-2.5 py-1 text-[11px] font-semibold text-[var(--secondary)]">
                      {cartUnits} {cartUnits === 1 ? "unidad" : "unidades"}
                    </span></Tooltip>
                  </div>
                  <div className="mt-3 flex items-end justify-between gap-3">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
                        Total a cobrar
                      </p>
                      <p className="mt-0.5 text-3xl font-bold tracking-tight text-[var(--primary-strong)]">
                        {formatCurrency(totalToPay)}
                      </p>
                    </div>
                    <div className="pb-1 text-right text-[11px] text-[var(--muted)]">
                      <p>Subtotal {formatCurrency(total)}</p>
                      {effectiveDiscountPercent > 0 ? (
                        <p className="mt-0.5 font-semibold text-[var(--primary-strong)]">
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
                          "relative flex min-h-11 min-w-0 items-center justify-start gap-2 rounded-xl border px-3 py-2 pr-8 text-left text-[11px] font-semibold transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--ring)]",
                          active
                            ? "border-[var(--primary-strong)] bg-[var(--primary-soft)] text-[var(--primary-strong)] shadow-[var(--shadow-sm)]"
                            : "border-[var(--border)] bg-white text-[var(--secondary)] hover:border-[var(--primary)]",
                        )}
                      >
                        <MethodIcon className="h-4 w-4 shrink-0" />
                        <span className="whitespace-nowrap">{PAYMENT_METHOD_LABELS[method]}</span>
                        {active ? <CircleCheck className="absolute right-2 h-3.5 w-3.5" /> : null}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-[112px_minmax(0,1fr)] gap-2 rounded-2xl border border-[var(--border)] bg-[#fbfdfc] p-3">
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
                  <Label htmlFor="sale-invoice-type">Comprobante</Label>
                  <Select
                    id="sale-invoice-type"
                    className="h-11"
                    value={invoiceType}
                    onChange={(event) => setInvoiceType(event.target.value as InvoiceType)}
                  >
                    <option value="consumer_final">Consumidor final</option>
                    <option value="fiscal_ticket">Ticket fiscal</option>
                  </Select>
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
                        Math.abs(mixedTotal - total) < 0.01
                          ? "font-semibold text-[var(--primary-strong)]"
                          : "font-semibold text-[var(--danger)]"
                      }
                    >
                      {formatCurrency(mixedTotal)} de {formatCurrency(total)}
                    </span>
                  </div>
                </div>
              ) : null}
              </div>

              <div className="shrink-0 border-t border-[var(--border)] bg-white/95 pt-3">
                <Button className="h-14 w-full text-base" disabled={!canCheckout || isSubmitting} onClick={handleCheckout}>
                  {isSubmitting ? <Spinner size="sm" /> : <CircleCheck className="h-5 w-5" />}
                  {isSubmitting ? "Completando venta..." : `Cobrar ${formatCurrency(totalToPay)}`}
                </Button>
              </div>
            </aside>
          </div>
        </CardContent>
      </Card>

      {showCreateModal ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[rgba(28,39,39,0.32)] p-4 backdrop-blur-sm sm:items-center">
          <div className="max-h-[calc(100vh-2rem)] w-full max-w-2xl overflow-y-auto rounded-3xl border border-white/80 bg-white/96 p-6 shadow-[0_36px_90px_-32px_rgba(16,39,36,0.55)] ring-1 ring-[var(--border)]/70 backdrop-blur-xl">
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
                  value={createForm.category}
                  onChange={(event) =>
                    setCreateForm((previous) => ({ ...previous, category: event.target.value }))
                  }
                >
                  <option value="general">General</option>
                  <option value="beverages">Bebidas</option>
                  <option value="snacks">Snacks</option>
                  <option value="cleaning">Limpieza</option>
                  <option value="services">Servicios</option>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="modal-price">Precio</Label>
                <Input
                  id="modal-price"
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={createForm.price}
                  onChange={(event) =>
                    setCreateForm((previous) => ({
                      ...previous,
                      price: Number(event.target.value),
                    }))
                  }
                />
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
                <Label htmlFor="modal-supplier">Proveedor</Label>
                <Input
                  id="modal-supplier"
                  placeholder="Opcional"
                  value={createForm.supplier}
                  onChange={(event) =>
                    setCreateForm((previous) => ({ ...previous, supplier: event.target.value }))
                  }
                />
              </div>

              <div className="md:col-span-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setShowCreateModal(false);
                    focusScannerInput();
                  }}
                >
                  Cancelar
                </Button>
                <Button type="submit" disabled={createProduct.isPending}>
                  {createProduct.isPending ? <Spinner size="sm" /> : null}
                  {createProduct.isPending ? "Guardando..." : "Guardar y agregar"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}
