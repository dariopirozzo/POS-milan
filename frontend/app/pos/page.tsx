"use client";

import { useRole } from "@/lib/auth/access";
import { MAX_SALE_UNITS } from "@/lib/sale-limits";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Plus, X } from "lucide-react";
import { toast } from "sonner";
import { useStore as useWorkspaceState } from "zustand";
import { ThermalSalePrintButton } from "@/components/thermal-sale-print-button";
import { AppShell } from "@/components/layout/app-shell";
import { ProductSearch } from "@/components/pos/product-search";
import { Button } from "@/components/ui/button";
import { ApiError, type CreateSaleInput, type Product, type SaleDetail } from "@/lib/api";
import { getStoredAuthSession, subscribeToAuthSession } from "@/lib/auth/session";
import { useCashRegisterOverview, useOpenCashRegister } from "@/lib/hooks/use-cash-register";
import { useProducts } from "@/lib/hooks/use-products";
import { useCreateSale } from "@/lib/hooks/use-sales";
import { useUsbBarcodeScanner } from "@/lib/hooks/use-usb-barcode-scanner";
import { getCachedProducts, getQueuedSales, queueOfflineSale } from "@/lib/offline/sales-queue";
import { createSaleReceiptPreview } from "@/lib/printing/sale-receipt";
import { formatCurrency } from "@/lib/utils";
import { createPosWorkspace, PosContext, type PosWorkspace, type PosDraft } from "@/store/pos-workspace";

const units = (cart: PosDraft["cart"]) => cart.reduce((n, item) => n + item.quantity, 0);
const subtotal = (cart: PosDraft["cart"]) => cart.reduce((n, item) => n + item.quantity * item.price, 0);
function networkFailure(error: unknown) {
  return !navigator.onLine || error instanceof TypeError ||
    (error instanceof Error && /tiempo de espera|timeout|network|failed to fetch/i.test(error.name + error.message));
}

function workspaceKey() {
  const user = getStoredAuthSession()?.user;
  return user ? `pos-milan.drafts.v1.${user.businessId}.${user.id}` : null;
}

export default function PosPage() {
  const key = useSyncExternalStore(subscribeToAuthSession, workspaceKey, () => null);
  return <AppShell title="Nueva venta" subtitle="Escaneá productos y completá la venta del POS seleccionado" headerVariant="sale">
    {key && <WorkspaceLoader key={key} storageKey={key} />}
  </AppShell>;
}

const workspaces = new Map<string, PosWorkspace>();
function WorkspaceLoader({ storageKey }: { storageKey: string }) {
  const [workspace] = useState(() => {
    const existing = workspaces.get(storageKey);
    if (existing) return existing;
    const created = createPosWorkspace(window.sessionStorage, storageKey);
    workspaces.set(storageKey, created);
    return created;
  });
  return <WorkspaceView workspace={workspace} />;
}

function WorkspaceView({ workspace }: { workspace: PosWorkspace }) {
  const { tabs, active } = useWorkspaceState(workspace.store);
  const catalog = useProducts();
  const [cache] = useState(getCachedProducts);
  const products = catalog.data ?? cache;
  const overview = useCashRegisterOverview();
  const open = useOpenCashRegister();
  const opening = useRef<Promise<void> | null>(null);
  const ensureOpen = async () => {
    if (!navigator.onLine || overview.data?.currentSession) return;
    opening.current ??= open.mutateAsync({ openingCash: 0, trigger: "automatic" }).then(() => {}).catch(async error => {
      if (!(error instanceof ApiError && error.status === 409)) throw error;
      if (!(await overview.refetch()).data?.currentSession) throw error;
    }).finally(() => { opening.current = null; });
    await opening.current;
  };
  const enqueue = useCallback((code: string) => {
    workspace.update(workspace.store.getState().active, tab =>
      tab.pending || tab.receipt || tab.fields.showInvoiceDialog || tab.fields.showCreateModal
        ? tab : { ...tab, scans: [...tab.scans, code] });
  }, [workspace]);
  const selected = tabs.find(tab => tab.id === active)!;
  useUsbBarcodeScanner({
    resetKey: active, enabled: !selected.pending && !selected.receipt && !selected.fields.showInvoiceDialog && !selected.fields.showCreateModal,
    onScan: enqueue,
  });
  return <>
    <nav aria-label="Ventas abiertas" className="mb-4 flex items-center gap-2 overflow-x-auto pb-1">
      {tabs.map(tab => <div key={tab.id} className={`flex shrink-0 items-center rounded-xl border ${tab.id === active ? "border-[var(--primary)] bg-[var(--primary-soft)]" : "border-[var(--border)] bg-white"}`}>
        <button type="button" aria-current={tab.id === active ? "page" : undefined} onClick={() => workspace.select(tab.id)} className="px-3 py-2 text-sm font-semibold">
          POS {tab.number} · {tab.pending ? "Cobro pendiente" : tab.receipt ? "Ticket listo" : formatCurrency(subtotal(tab.cart) * (1 - Number(tab.fields.discountPercent || 0) / 100))}
        </button>
        {tab.number !== 1 && <button type="button" aria-label={`Cerrar POS ${tab.number}`} disabled={!!tab.pending} className="p-2 disabled:opacity-30" onClick={() => {
          if ((tab.cart.length || tab.scans.length || tab.fields.showCreateModal) && !window.confirm(`¿Descartar la venta del POS ${tab.number}?`)) return;
          workspace.close(tab.id);
        }}><X size={15} /></button>}
      </div>)}
      <Button aria-label="Agregar POS" variant="outline" onClick={workspace.add}><Plus size={18} /></Button>
    </nav>
    {tabs.map(tab => <SalePanel key={tab.id} workspace={workspace} tab={tab} active={tab.id === active}
      products={products} loading={catalog.isLoading} ensureOpen={ensureOpen} />)}
  </>;
}

function SalePanel({ workspace, tab, active, products, loading, ensureOpen }: {
  workspace: PosWorkspace; tab: PosDraft; active: boolean; products: Product[]; loading: boolean; ensureOpen: () => Promise<void>;
}) {
  const { id } = tab;
  const scope = useMemo(() => ({ workspace, id }), [workspace, id]);
  const mutation = useCreateSale();
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const catalog = useMemo(() => new Map(products.map(p => [p.id, p])), [products]);
  const cart = useMemo(() => tab.cart.map(item => ({ ...item, product: catalog.get(item.product.id) ?? item.product })), [tab.cart, catalog]);
  const editCart = (edit: (items: PosDraft["cart"]) => PosDraft["cart"]) =>
    workspace.update(id, draft => draft.pending || draft.receipt ? draft : { ...draft, cart: edit(draft.cart) });
  const add = async (product: Product) => {
    try { await ensureOpen(); }
    catch (error) { if (!networkFailure(error)) throw error; }
    const draft = workspace.read(id);
    if (!draft || draft.pending || draft.receipt) return false;
    if (units(draft.cart) >= MAX_SALE_UNITS) { toast.error(`Máximo de ${MAX_SALE_UNITS} unidades por venta.`); return false; }
    editCart(items => items.some(i => i.product.id === product.id)
      ? items.map(i => i.product.id === product.id ? { ...i, quantity: i.quantity + 1 } : i)
      : [...items, { product, quantity: 1, price: product.price }]);
    return true;
  };
  const finishScan = useCallback(() => workspace.update(id, draft => ({ ...draft, scans: draft.scans.slice(1) })), [id, workspace]);
  const submit = async (payload: CreateSaleInput) => {
    if (sending.current) return false;
    sending.current = true;
    setBusy(true);
    try {
      workspace.update(id, draft => ({ ...draft, pending: payload }));
      let sale: SaleDetail;
      const queued = getQueuedSales().find(s => s.payload.clientReference === payload.clientReference);
      if (queued) sale = queued.receiptSale;
      else {
        try {
          if (!navigator.onLine) throw new TypeError("offline");
          await ensureOpen();
          sale = (await mutation.mutateAsync(payload)).sale;
        } catch (error) {
          if (!networkFailure(error)) {
            if (error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408) {
              workspace.update(id, draft => ({ ...draft, pending: undefined }));
            }
            throw error;
          }
          sale = queueOfflineSale({ reason: navigator.onLine ? "network_error" : "offline", payload,
            productsById: new Map(cart.map(i => [i.product.id, i.product])) }).receiptSale;
          toast.warning(`POS ${tab.number}: venta guardada para sincronizar.`);
        }
      }
      workspace.update(id, draft => draft.pending?.clientReference === payload.clientReference
        ? { ...draft, cart: [], scans: [], fields: {}, pending: undefined, receipt: sale } : draft);
      if (sale.billingStatus === "pending") toast.warning(`POS ${tab.number}: comprobante fiscal pendiente.`);
      return true;
    } catch (error) {
      toast.error(`POS ${tab.number}: ${error instanceof Error ? error.message : "No se pudo registrar la venta."}`);
      return false;
    } finally { sending.current = false; setBusy(false); }
  };
  return <PosContext.Provider value={tab.receipt ? null : scope}>
    {tab.receipt ? active && <Receipt sale={tab.receipt} close={() => workspace.update(id, draft => ({ ...draft, fields: {}, receipt: undefined }))} />
      : tab.pending ? active && <div role="status" className="rounded-xl border bg-white p-5">
        {busy ? "Registrando venta…" : <Button onClick={() => void submit(tab.pending!)}>Recuperar cobro de POS {tab.number}</Button>}
      </div> : <ProductSearch active={active} scan={tab.scans[0]} finishScan={finishScan}
        products={products} cart={cart} cartUnits={units(cart)} total={subtotal(cart)} isCatalogLoading={loading}
        onAddProduct={add} onClearCart={() => editCart(() => [])}
        onRemove={key => editCart(items => items.filter(i => i.product.id !== key))}
        onUpdateQuantity={(key, quantity) => editCart(items => items.map(i => {
          if (i.product.id !== key) return i;
          const available = MAX_SALE_UNITS - units(items) + i.quantity;
          if (quantity > available) toast.warning(`Máximo de ${MAX_SALE_UNITS} unidades por venta.`);
          return { ...i, quantity: Math.max(1, Math.min(quantity, available)) };
        }))}
        onUpdatePrice={(key, raw) => {
          const price = raw.replace(/\s/g, "").replace(/,/g, ".").split("*").reduce((n, v) => n * Number(v), 1);
          if (Number.isFinite(price)) editCart(items => items.map(i => i.product.id === key ? { ...i, price: Math.max(0, Number(price.toFixed(2))) } : i));
        }}
        onCheckout={options => {
          const draft = workspace.read(id);
          if (!draft || draft.pending || draft.receipt || !draft.cart.length || draft.scans.length || units(draft.cart) > MAX_SALE_UNITS) return Promise.resolve(false);
          return submit({ ...options, clientReference: crypto.randomUUID?.() ?? `pos-${Date.now()}-${Math.random()}`,
            items: draft.cart.map(i => ({ productId: i.product.id, quantity: i.quantity, price: i.price })) });
        }} />}
  </PosContext.Provider>;
}

function Receipt({ sale, close }: { sale: SaleDetail; close: () => void }) {
  const admin = useRole() === "admin";
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!admin) return;
    let alive = true;
    let release: (() => void) | undefined;
    void createSaleReceiptPreview(sale).then(preview => {
      if (!alive) { preview.cleanup?.(); return; }
      release = preview.cleanup;
      setUrl(preview.url);
    }).catch(() => { if (alive) toast.warning("Venta registrada. No se pudo abrir la vista previa."); });
    return () => { alive = false; release?.(); };
  }, [sale, admin]);
  return <section aria-label={admin ? "Vista previa de ticket" : "Ticket de venta"} className="rounded-xl border bg-white p-4">
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <strong className="mr-auto">Ticket de venta</strong>
      <ThermalSalePrintButton sale={sale} />
      <Button onClick={close}>Cerrar ticket</Button>
    </div>
    {admin && url && <iframe title="Vista previa del ticket" src={`${url}#toolbar=0`} className="h-[65vh] w-full" />}
  </section>;
}
