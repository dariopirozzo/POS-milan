"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { AppShell } from "@/components/layout/app-shell";
import { ProductSearch } from "@/components/pos/product-search";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { LoadingState } from "@/components/ui/spinner";
import { ApiError, type InvoiceType, type PaymentAllocation, type PaymentMethod } from "@/lib/api";
import { useCashRegisterOverview, useOpenCashRegister } from "@/lib/hooks/use-cash-register";
import { createSaleReceiptPreview, downloadSaleReceiptPdf } from "@/lib/printing/sale-receipt";
import { useProducts } from "@/lib/hooks/use-products";
import { useCreateSale } from "@/lib/hooks/use-sales";
import { getPendingQueuedSalesCount, queueOfflineSale } from "@/lib/offline/sales-queue";
import { useStore } from "@/store/useStore";

const MAX_SALE_UNITS = 100;

export default function PosPage() {
  const { data: products, isLoading } = useProducts();
  const createSale = useCreateSale();
  const cashRegisterOverview = useCashRegisterOverview();
  const openCashRegister = useOpenCashRegister();
  const { cart, addToCart, removeFromCart, updateQuantity, updatePrice, clearCart, cartTotal } =
    useStore();
  const openingCashPromiseRef = useRef<Promise<void> | null>(null);
  const previewCleanupRef = useRef<(() => void) | null>(null);
  const receiptIframeRef = useRef<HTMLIFrameElement | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<{ url: string; fileName: string } | null>(null);
  const cartUnits = useMemo(() => cart.reduce((sum, item) => sum + item.quantity, 0), [cart]);
  const productMap = useMemo(
    () => new Map((products ?? []).map((product) => [product.id, product])),
    [products],
  );

  const closeReceiptPreview = useCallback(() => {
    setReceiptPreview(null);
    previewCleanupRef.current?.();
    previewCleanupRef.current = null;
  }, []);

  useEffect(
    () => () => {
      previewCleanupRef.current?.();
      previewCleanupRef.current = null;
    },
    [],
  );

  const ensureCashRegisterOpen = useCallback(async () => {
    if (cashRegisterOverview.data?.currentSession) {
      return;
    }

    if (openingCashPromiseRef.current) {
      return openingCashPromiseRef.current;
    }

    openingCashPromiseRef.current = openCashRegister
      .mutateAsync({ openingCash: 0, trigger: "automatic" })
      .then(() => {
        toast.success("Caja abierta automáticamente para continuar con la venta.");
      })
      .catch(async (error) => {
        if (error instanceof ApiError && error.status === 409) {
          await cashRegisterOverview.refetch();
          return;
        }

        throw error;
      })
      .finally(() => {
        openingCashPromiseRef.current = null;
      });

    return openingCashPromiseRef.current;
  }, [cashRegisterOverview, openCashRegister]);

  const syncOrRejectCart = () => {
    if (cartUnits > MAX_SALE_UNITS) {
      toast.error(`La venta no puede superar ${MAX_SALE_UNITS} unidades en total.`);
      return false;
    }

    for (const item of cart) {
      const latest = productMap.get(item.product.id);

      if (!latest) {
        removeFromCart(item.product.id);
        toast.error(`El producto ${item.product.name} ya no existe. Lo saqué del carrito.`);
        return false;
      }

      if (latest.stock <= 0) {
        removeFromCart(item.product.id);
        toast.error(`${latest.name} no tiene stock disponible. Lo saqué del carrito.`);
        return false;
      }

      if (item.quantity > latest.stock) {
        updateQuantity(item.product.id, latest.stock);
        toast.error(
          `${latest.name} solo tiene ${latest.stock} unidades disponibles. Ajusté la cantidad en el carrito.`,
        );
        return false;
      }
    }

    return true;
  };

  const handleAddProduct = async (productId: string) => {
    if (cartUnits >= MAX_SALE_UNITS) {
      toast.error(`Solo se permiten hasta ${MAX_SALE_UNITS} unidades por venta.`);
      return;
    }

    const latest = productMap.get(productId);

    if (!latest) {
      toast.error("El producto ya no está disponible.");
      return;
    }

    const cartItem = cart.find((item) => item.product.id === productId);
    const nextQuantity = (cartItem?.quantity ?? 0) + 1;
    const currentOtherUnits = cartUnits - (cartItem?.quantity ?? 0);
    const remainingUnits = Math.max(0, MAX_SALE_UNITS - currentOtherUnits);

    if (remainingUnits <= 0) {
      toast.error(`Solo se permiten hasta ${MAX_SALE_UNITS} unidades por venta.`);
      return;
    }

    if (latest.stock < nextQuantity || nextQuantity > remainingUnits) {
      toast.error(
        nextQuantity > remainingUnits
          ? `Solo se permiten hasta ${MAX_SALE_UNITS} unidades por venta.`
          : latest.stock > 0
            ? `${latest.name} solo tiene ${latest.stock} unidades disponibles.`
            : `${latest.name} no tiene stock disponible.`,
      );
      return;
    }

    await ensureCashRegisterOpen();
    addToCart(latest);
  };

  const handleUpdateQuantity = (productId: string, quantity: number) => {
    const latest = productMap.get(productId);

    if (!latest) {
      removeFromCart(productId);
      toast.error("El producto ya no existe. Lo saqué del carrito.");
      return;
    }

    if (latest.stock <= 0) {
      removeFromCart(productId);
      toast.error(`${latest.name} se quedó sin stock. Lo saqué del carrito.`);
      return;
    }

    const currentItem = cart.find((item) => item.product.id === productId);
    const currentQuantity = currentItem?.quantity ?? 0;
    const otherUnits = cartUnits - currentQuantity;
    const maxAllowedQuantity = Math.max(0, Math.min(latest.stock, MAX_SALE_UNITS - otherUnits));
    const nextQuantity = Math.max(1, Math.min(quantity, maxAllowedQuantity));

    if (quantity > nextQuantity) {
      if (maxAllowedQuantity <= 0) {
        toast.error(`Solo se permiten hasta ${MAX_SALE_UNITS} unidades por venta.`);
        return;
      }

      if (nextQuantity < quantity) {
        toast.error(
          nextQuantity === latest.stock
            ? `${latest.name} solo tiene ${latest.stock} unidades disponibles.`
            : `Solo se permiten hasta ${MAX_SALE_UNITS} unidades por venta.`,
        );
      }
    }

    updateQuantity(productId, nextQuantity);
  };

  const handleUpdatePrice = (productId: string, nextPriceRaw: string) => {
    const normalized = nextPriceRaw.replace(/\s+/g, "").replace(/,/g, ".").trim();
    if (!normalized) {
      updatePrice(productId, 0);
      return;
    }

    const parsed =
      normalized.includes("*")
        ? normalized
            .split("*")
            .map((chunk) => Number.parseFloat(chunk))
            .reduce((acc, value) => acc * value, 1)
        : Number.parseFloat(normalized);

    if (!Number.isFinite(parsed)) {
      return;
    }

    updatePrice(productId, parsed);
  };

  const handleCheckout = async (payload: {
    invoiceType: InvoiceType;
    paymentMethod: PaymentMethod;
    paymentBreakdown?: PaymentAllocation[];
    discountPercentage?: number;
    printRequested?: boolean;
  }) => {
    if (!cart.length) {
      toast.error("Agregá productos al carrito");
      return;
    }

    if (!syncOrRejectCart()) {
      return;
    }

    if (cartUnits > MAX_SALE_UNITS) {
      toast.error(`La venta no puede superar ${MAX_SALE_UNITS} unidades en total.`);
      return;
    }

    const clientReference =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `sale-${Date.now()}`;
    const salePayload = {
      clientReference,
      invoiceType: payload.invoiceType,
      paymentMethod: payload.paymentMethod,
      paymentBreakdown: payload.paymentBreakdown,
      discountPercentage: payload.discountPercentage,
      printRequested: payload.printRequested,
      items: cart.map((item) => ({
        productId: item.product.id,
        quantity: item.quantity,
        price: item.price,
      })),
    } as const;

    const completeOfflineSale = async (reason: "offline" | "network_error") => {
      const queued = queueOfflineSale({
        reason,
        productsById: productMap,
        payload: salePayload,
      });

      try {
        const preview = await createSaleReceiptPreview(queued.receiptSale);
        previewCleanupRef.current?.();
        previewCleanupRef.current = preview.cleanup ?? null;
        setReceiptPreview({ url: preview.url, fileName: preview.fileName });
      } catch {
        await downloadSaleReceiptPdf(queued.receiptSale);
      }

      clearCart();
      toast.warning(
        `Sin internet: venta guardada localmente. Tenés ${getPendingQueuedSalesCount()} venta(s) pendiente(s) para sincronizar.`,
      );
    };

    if (!navigator.onLine) {
      await completeOfflineSale("offline");
      return;
    }

    try {
      await ensureCashRegisterOpen();

      const result = await createSale.mutateAsync({
        ...salePayload,
        invoiceType: payload.invoiceType,
      });

      try {
        const preview = await createSaleReceiptPreview(result.sale);
        previewCleanupRef.current?.();
        previewCleanupRef.current = preview.cleanup ?? null;
        setReceiptPreview({ url: preview.url, fileName: preview.fileName });
      } catch {
        await downloadSaleReceiptPdf(result.sale);
      }

      clearCart();

      if (result.sale.invoiceType === "fiscal_ticket" && result.sale.billingStatus === "pending") {
        toast.warning(
          `${result.sale.billingError ?? "Falló la conexión con ARCA. La venta quedó pendiente de facturación."} Se abrió la vista previa del ticket consumidor final.`,
        );
      } else {
        toast.success("Venta registrada. Se abrió la vista previa del ticket.");
      }
    } catch (error) {
      const isOfflineError =
        !navigator.onLine ||
        (error instanceof Error && /timeout/i.test(error.message.toLowerCase())) ||
        (error instanceof TypeError && /fetch/i.test(error.message)) ||
        (error instanceof Error && /network|internet|failed to fetch/i.test(error.message.toLowerCase()));

      if (!isOfflineError) {
        const message = error instanceof Error ? error.message : "No se pudo registrar la venta";
        toast.error(message);
        return;
      }

      await completeOfflineSale(navigator.onLine ? "network_error" : "offline");
    }
  };

  return (
    <AppShell
      title="Nueva venta"
      subtitle="Escaneá productos, elegí el medio de pago y completá la operación"
      headerVariant="sale"
      headerBadge={`${cartUnits} ${cartUnits === 1 ? "unidad" : "unidades"}`}
      headerBadgeTooltip="Cantidad total de unidades agregadas a la venta actual, sumando las cantidades de todos los productos."
    >
      {isLoading ? (
        <Card><LoadingState label="Preparando el punto de venta..." /></Card>
      ) : (
        <ProductSearch
          products={products ?? []}
          cart={cart}
          total={cartTotal()}
          cartUnits={cartUnits}
          isCatalogLoading={isLoading}
          isSubmitting={createSale.isPending}
          onAddProduct={(product) => handleAddProduct(product.id)}
          onUpdateQuantity={handleUpdateQuantity}
          onUpdatePrice={handleUpdatePrice}
          onRemove={removeFromCart}
          onClearCart={clearCart}
          onCheckout={handleCheckout}
        />
      )}

      {receiptPreview ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#102724]/65 p-4 backdrop-blur-sm">
          <div className="flex h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-white/70 bg-white shadow-[0_36px_90px_-32px_rgba(16,39,36,0.55)]">
            <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
              <p className="text-sm font-semibold text-[var(--foreground)]">Vista previa de ticket</p>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    try {
                      receiptIframeRef.current?.contentWindow?.focus();
                      receiptIframeRef.current?.contentWindow?.print();
                    } catch {
                      window.open(receiptPreview.url, "_blank", "noopener,noreferrer");
                    }
                  }}
                >
                  Imprimir
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    const link = document.createElement("a");
                    link.href = receiptPreview.url;
                    link.download = receiptPreview.fileName;
                    document.body.appendChild(link);
                    link.click();
                    link.remove();
                  }}
                >
                  Descargar
                </Button>
                <Button type="button" onClick={closeReceiptPreview}>Cerrar</Button>
              </div>
            </div>
            <iframe
              ref={receiptIframeRef}
              title="Vista previa del ticket"
              src={receiptPreview.url}
              className="h-full w-full border-0"
            />
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
