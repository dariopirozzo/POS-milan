import { getStoredAuthSession } from "@/lib/auth/session";
import type { CreateSaleInput, Product, SaleDetail } from "@/lib/api";

const PRODUCTS_CACHE_KEY = "POS-Milan.products.cache.v1";
const SALES_QUEUE_KEY = "POS-Milan.sales.queue.v1";

export type QueuedSale = {
  id: string;
  createdAt: string;
  reason: "offline" | "network_error";
  payload: CreateSaleInput;
  receiptSale: SaleDetail;
  syncAttempts: number;
  lastError: string | null;
  syncedAt: string | null;
};

function hasWindow() {
  return typeof window !== "undefined";
}

function safeParse<T>(value: string | null, fallback: T): T {
  if (!value) return fallback;

  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function scopedKey(key: string) {
  const user = getStoredAuthSession()?.user;
  // Existing installations used the shared keys with the original admin.
  if (user?.role === "admin") return key;
  return user ? `${key}.${user.businessId}.${user.id}` : `${key}.signed-out`;
}

function readQueue(): QueuedSale[] {
  if (!hasWindow()) return [];
  return safeParse<QueuedSale[]>(window.localStorage.getItem(scopedKey(SALES_QUEUE_KEY)), []);
}

function writeQueue(items: QueuedSale[]) {
  if (!hasWindow()) return;
  window.localStorage.setItem(scopedKey(SALES_QUEUE_KEY), JSON.stringify(items));
}

function generateLocalId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }

  return `offline-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function roundAmount(value: number) {
  return Number(value.toFixed(2));
}

function discountParts(subtotal: number, discountPercentage?: number) {
  const percent = Number(discountPercentage ?? 0);
  const safePercent = Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0;
  const amount = roundAmount((subtotal * safePercent) / 100);
  return { percent: safePercent, amount };
}

export function cacheProductsLocally(products: Product[]) {
  if (!hasWindow()) return;
  try {
    window.localStorage.setItem(
      scopedKey(PRODUCTS_CACHE_KEY),
      JSON.stringify({ updatedAt: new Date().toISOString(), items: products }),
    );
  } catch {
    // El catálogo en línea sigue disponible si el navegador no puede guardar la copia.
  }
}

export function getCachedProducts(): Product[] {
  if (!hasWindow()) return [];
  const payload = safeParse<{ updatedAt?: string; items?: Product[] }>(
    window.localStorage.getItem(scopedKey(PRODUCTS_CACHE_KEY)),
    {},
  );

  if (!Array.isArray(payload.items)) return [];
  // Las copias guardadas antes del orden estable pueden repetir un ID.
  return Array.from(new Map(payload.items.map(product => [product.id, product])).values());
}

export function getQueuedSales() {
  return readQueue();
}

export function getPendingQueuedSalesCount() {
  return readQueue().filter((item) => !item.syncedAt).length;
}

export function removeQueuedSale(id: string) {
  const next = readQueue().filter((item) => item.id !== id);
  writeQueue(next);
}

export function markQueuedSaleSyncAttempt(id: string, error: string | null) {
  const next = readQueue().map((item) => {
    if (item.id !== id) return item;

    return {
      ...item,
      syncAttempts: item.syncAttempts + 1,
      lastError: error,
      syncedAt: error ? null : new Date().toISOString(),
    } satisfies QueuedSale;
  });

  writeQueue(next);
}

export function queueOfflineSale(input: {
  payload: CreateSaleInput;
  reason: QueuedSale["reason"];
  productsById: Map<string, Product>;
}): QueuedSale {
  const createdAt = new Date().toISOString();
  const id = generateLocalId();
  const subtotal = roundAmount(
    input.payload.items.reduce((sum, item) => sum + Number(item.price ?? 0) * Number(item.quantity ?? 0), 0),
  );
  const discount = discountParts(subtotal, input.payload.discountPercentage);
  const total = roundAmount(Math.max(subtotal - discount.amount, 0));
  const requiresFiscalInvoice = input.payload.paymentMethod !== "cash" &&
    !(input.payload.paymentMethod === "transfer" && !input.payload.customerId && input.payload.invoiceType === "consumer_final");

  const sale: SaleDetail = {
    id,
    status: "completed",
    ticketNumber: null,
    subtotal,
    discountPercentage: discount.percent,
    discountAmount: discount.amount,
    total,
    createdAt,
    invoiceType: requiresFiscalInvoice ? "fiscal_ticket" : "consumer_final",
    paymentMethod: input.payload.paymentMethod,
    paymentBreakdown:
      input.payload.paymentBreakdown && input.payload.paymentBreakdown.length > 0
        ? input.payload.paymentBreakdown
        : [{ method: input.payload.paymentMethod === "mixed" ? "cash" : input.payload.paymentMethod, amount: total }],
    itemCount: input.payload.items.reduce((sum, item) => sum + Number(item.quantity ?? 0), 0),
    ticketStatus: input.payload.printRequested ? "ready" : "not_requested",
    billingStatus: requiresFiscalInvoice ? "pending" : "not_applicable",
    billingError: requiresFiscalInvoice
      ? "Venta guardada localmente. Pendiente de facturación cuando sincronices."
      : null,
    fiscalInvoice: null,
    soldBy: null,
    customer: null,
    cashRegisterSession: null,
    ticketPayload: null,
    items: input.payload.items.map((item, index) => {
      const product = input.productsById.get(item.productId);
      const quantity = Number(item.quantity ?? 0);
      const price = Number(item.price ?? product?.price ?? 0);

      return {
        id: `${id}-item-${index}`,
        productId: item.productId,
        name: product?.name ?? "Producto",
        barcode: product?.barcode,
        quantity,
        price,
        total: roundAmount(quantity * price),
      };
    }),
  };

  const queued: QueuedSale = {
    id,
    createdAt,
    reason: input.reason,
    payload: input.payload,
    receiptSale: sale,
    syncAttempts: 0,
    lastError: null,
    syncedAt: null,
  };

  writeQueue([queued, ...readQueue()]);
  return queued;
}
