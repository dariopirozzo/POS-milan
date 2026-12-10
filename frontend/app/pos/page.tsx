"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { AppShell } from "@/components/layout/app-shell";
import { ProductSearch } from "@/components/pos/product-search";
import { ThermalSalePrintButton } from "@/components/thermal-sale-print-button";
import { isCreditableInvoice, SaleCreditNoteButton } from "@/components/sale-credit-note";
import { Button } from "@/components/ui/button";
import { Modal, ModalPanel } from "@/components/ui/modal";
import { ApiError, type CreateSaleInput, type Product } from "@/lib/api";
import { useCashRegisterOverview, useOpenCashRegister } from "@/lib/hooks/use-cash-register";
import { createSaleReceiptPreview, downloadSaleReceiptPdf } from "@/lib/printing/sale-receipt";
import { useProducts } from "@/lib/hooks/use-products";
import { useCreateSale } from "@/lib/hooks/use-sales";
import { getCachedProducts, getPendingQueuedSalesCount, queueOfflineSale } from "@/lib/offline/sales-queue";
import { useStore } from "@/store/useStore";

const MAX_SALE_UNITS = 100;

export default function PosPage() {
  const { data: products, isLoading } = useProducts();
  const [cachedProducts, setCachedProducts] = useState<Product[]>([]);
  const [resolvedProducts, setResolvedProducts] = useState<Record<string, Product>>({});
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setCachedProducts(getCachedProducts()));
    return () => window.cancelAnimationFrame(frame);
  }, []);
  const createSale = useCreateSale();
  const cashRegisterOverview = useCashRegisterOverview();
  const openCashRegister = useOpenCashRegister();
  const { cart, addToCart, removeFromCart, updateQuantity, updatePrice, clearCart, cartTotal } =
    useStore();
  const openingCashPromiseRef = useRef<Promise<void> | null>(null);
  const previewCleanupRef = useRef<(() => void) | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<{ url: string; fileName: string; sale: Parameters<typeof createSaleReceiptPreview>[0] } | null>(null);
  const cartUnits = useMemo(() => cart.reduce((sum, item) => sum + item.quantity, 0), [cart]);
  const productMap = useMemo(
    () => new Map([...((products ?? cachedProducts).map((product) => [product.id, product] as const)), ...Object.values(resolvedProducts).map((product) => [product.id, product] as const)]),
    [products, cachedProducts, resolvedProducts],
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

    }

    return true;
  };

  const handleAddProduct = async (product: Product): Promise<boolean> => {
    if (cartUnits >= MAX_SALE_UNITS) {
      toast.error(`Solo se permiten hasta ${MAX_SALE_UNITS} unidades por venta.`);
      return false;
    }

    const latest = product;
    const productId = product.id;
    setResolvedProducts((previous) => ({ ...previous, [productId]: product }));

    const cartItem = cart.find((item) => item.product.id === productId);
    const nextQuantity = (cartItem?.quantity ?? 0) + 1;
    const currentOtherUnits = cartUnits - (cartItem?.quantity ?? 0);
    const remainingUnits = Math.max(0, MAX_SALE_UNITS - currentOtherUnits);

    if (remainingUnits <= 0) {
      toast.error(`Solo se permiten hasta ${MAX_SALE_UNITS} unidades por venta.`);
      return false;
    }

    if (nextQuantity > remainingUnits) {
      toast.error(`Solo se permiten hasta ${MAX_SALE_UNITS} unidades por venta.`);
      return false;
    }

    await ensureCashRegisterOpen();
    addToCart(latest);
    return true;
  };

  const handleUpdateQuantity = (productId: string, quantity: number) => {
    const latest = productMap.get(productId);

    if (!latest) {
      removeFromCart(productId);
      toast.error("El producto ya no existe. Lo saqué del carrito.");
      return;
    }

    const currentItem = cart.find((item) => item.product.id === productId);
    const currentQuantity = currentItem?.quantity ?? 0;
    const otherUnits = cartUnits - currentQuantity;
    const maxAllowedQuantity = Math.max(0, MAX_SALE_UNITS - otherUnits);
    const nextQuantity = Math.max(1, Math.min(quantity, maxAllowedQuantity));

    if (quantity > nextQuantity) {
      if (maxAllowedQuantity <= 0) {
        toast.error(`Solo se permiten hasta ${MAX_SALE_UNITS} unidades por venta.`);
        return;
      }

      if (nextQuantity < quantity) {
        toast.error(`Solo se permiten hasta ${MAX_SALE_UNITS} unidades por venta.`);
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

  const handleCheckout = async (payload: Omit<CreateSaleInput, "items" | "clientReference">) => {
    if (!cart.length) {
      toast.error("Agregá productos al carrito");
      return false;
    }

    if (!syncOrRejectCart()) {
      return false;
    }

    if (cartUnits > MAX_SALE_UNITS) {
      toast.error(`La venta no puede superar ${MAX_SALE_UNITS} unidades en total.`);
      return false;
    }

    const clientReference =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `sale-${Date.now()}`;
    const salePayload = {
      ...payload,
      clientReference,
      items: cart.map((item) => ({
        productId: item.product.id,
        quantity: item.quantity,
        price: item.price,
      })),
    } as const;

    const openCheckoutReceipt = async (sale: Parameters<typeof createSaleReceiptPreview>[0]) => {
      try {
        const preview = await createSaleReceiptPreview(sale);
        previewCleanupRef.current?.();
        previewCleanupRef.current = preview.cleanup ?? null;
        setReceiptPreview({ url: preview.url, fileName: preview.fileName, sale });
      } catch {
        try {
          await downloadSaleReceiptPdf(sale);
        } catch {
          toast.warning("La venta se registró. No se pudo abrir el comprobante.");
        }
      }
    };

    const completeOfflineSale = async (reason: "offline" | "network_error") => {
      let queued;
      try {
        queued = queueOfflineSale({ reason, productsById: productMap, payload: salePayload });
      } catch {
        toast.error("No se pudo guardar la venta en este dispositivo.");
        return false;
      }
      clearCart();
      await openCheckoutReceipt(queued.receiptSale);
      toast.warning(
        `Sin internet: venta guardada localmente. Tenés ${getPendingQueuedSalesCount()} venta(s) pendiente(s) para sincronizar.`,
      );
      return true;
    };

    if (!navigator.onLine) {
      return completeOfflineSale("offline");
    }

    try {
      await ensureCashRegisterOpen();

      const result = await createSale.mutateAsync(salePayload);

      clearCart();
      await openCheckoutReceipt(result.sale);

      if (result.sale.invoiceType === "fiscal_ticket" && result.sale.billingStatus === "pending") {
        toast.warning(
          `Venta registrada con la factura pendiente. ${result.sale.billingError ?? "Falló la conexión con ARCA."}`,
        );
      } else {
        toast.success("Venta registrada.");
      }
      return true;
    } catch (error) {
      const isOfflineError =
        !navigator.onLine ||
        (error instanceof Error && (error.name === "TimeoutError" || /timeout/i.test(error.message))) ||
        (error instanceof TypeError && /fetch/i.test(error.message)) ||
        (error instanceof Error && /network|internet|failed to fetch/i.test(error.message.toLowerCase()));

      if (!isOfflineError) {
        const message = error instanceof Error ? error.message : "No se pudo registrar la venta";
        toast.error(message);
        return false;
      }

      return completeOfflineSale(navigator.onLine ? "network_error" : "offline");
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
        <ProductSearch
          products={products ?? cachedProducts}
          cart={cart}
          total={cartTotal()}
          cartUnits={cartUnits}
          isCatalogLoading={isLoading}
          isSubmitting={createSale.isPending}
          onAddProduct={handleAddProduct}
          onUpdateQuantity={handleUpdateQuantity}
          onUpdatePrice={handleUpdatePrice}
          onRemove={removeFromCart}
          onClearCart={clearCart}
          onCheckout={handleCheckout}
        />

      {receiptPreview ? (
        <Modal label="Vista previa de ticket" onClose={closeReceiptPreview}>
          <ModalPanel className="flex h-full max-w-5xl flex-col overflow-hidden">
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] p-3 sm:px-5 sm:py-4">
              <p className="text-sm font-semibold text-[var(--foreground)]">Vista previa de ticket</p>
              <div className="flex flex-wrap items-center gap-2">
                <ThermalSalePrintButton sale={receiptPreview.sale} />
                {isCreditableInvoice(receiptPreview.sale.fiscalInvoice) && <SaleCreditNoteButton saleId={receiptPreview.sale.id} />}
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
                  Descargar PDF
                </Button>
                <Button type="button" onClick={closeReceiptPreview}>Cerrar</Button>
              </div>
            </div>
            <iframe
              title="Vista previa del ticket"
              src={receiptPreview.url}
              className="min-h-0 w-full flex-1 border-0"
            />
          </ModalPanel>
        </Modal>
      ) : null}
    </AppShell>
  );
}
