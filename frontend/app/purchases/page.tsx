"use client";

import { useRole } from "@/lib/auth/access";
import { PurchaseDetailModal, type LocalPurchaseDetail, type PurchaseRow } from "@/components/purchases/purchase-detail-modal";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  Eye,
  FileClock,
  Minus,
  Package,
  Pencil,
  Plus,
  Search,
  ShoppingBasket,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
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
import { getProductByBarcode, getProducts, matchesBarcode } from "@/lib/api/products";
import { getSuppliers, type Supplier } from "@/lib/api/suppliers";
import { useProducts } from "@/lib/hooks/use-products";
import { useUsbBarcodeScanner } from "@/lib/hooks/use-usb-barcode-scanner";
import { formatCurrency, matchesSearchTokens, normalizeSearchText } from "@/lib/utils";

type PurchaseList = { items: PurchaseRow[]; total: number; page: number };
type PurchaseCartItem = {
  product: Product;
  quantity: number;
  cost: string;
  profitPercentage: string;
  lineId?: string;
  originalCost?: number;
  unavailable?: boolean;
};
type PurchaseDraftRow = {
  id: string;
  supplierId?: string;
  supplier: string;
  invoiceNumber: string;
  notes: string;
  items: Array<{ productId: string; quantity: number; cost: string | number; profitPercentage: string | number }>;
  updatedAt: string;
};

function getInitials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function finishItemEdit(event: KeyboardEvent<HTMLInputElement>) {
  if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
  event.preventDefault();
  event.currentTarget.blur();
}

function normalizeBarcode(value: string) {
  return value.trim().replace(/\s+/g, "").toLowerCase();
}

export default function PurchasesPage() {
  const admin = useRole() === "admin";
  const queryClient = useQueryClient();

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
  const [tab, setTab] = useState<"registered" | "drafts">("registered");
  const [draftId, setDraftId] = useState<string | null>(null);
  const [editing, setEditing] = useState<LocalPurchaseDetail | null>(null);
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const productSearchInputRef = useRef<HTMLInputElement | null>(null);
  const lastScannedRef = useRef<{ code: string; at: number } | null>(null);

  const purchases = useQuery({
    queryKey: ["purchases", page],
    queryFn: ({ signal }) => apiRequest<PurchaseList>(`/purchases?page=${page}`, { signal }),
  });
  const drafts = useQuery({ queryKey: ["purchase-drafts"], queryFn: ({ signal }) => apiRequest<{ items: PurchaseDraftRow[] }>("/purchases/drafts", { signal }) });
  const suppliers = useQuery({
    queryKey: ["suppliers"],
    queryFn: ({ signal }) => getSuppliers(signal),
    enabled: creating,
  });
  const productsQuery = useProducts();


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
          ),
      )
      .slice(0, 40);
  }, [productSearch, productsQuery.data]);

  const addProductToCart = useCallback((product: Product) => {
    setCart((current) => {
      const existing = current.find((item) => item.product.id === product.id);
      if (existing) {
        return current.map((item) =>
          item === existing ? { ...item, quantity: item.quantity + 1 } : item,
        );
      }
      return [
        {
          product,
          quantity: 1,
          cost: String(product.cost ?? 0),
          profitPercentage: String(product.profitPercentage),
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

  const updateCartItem = (
    lineKey: string,
    patch: Partial<Pick<PurchaseCartItem, "quantity" | "cost" | "profitPercentage">>,
  ) => {
    setCart((current) =>
      current.map((item) => ((item.lineId ?? item.product.id) === lineKey ? { ...item, ...patch } : item)),
    );
  };

  const removeCartItem = (lineKey: string) => {
    setCart((current) => current.filter((item) => (item.lineId ?? item.product.id) !== lineKey));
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
    setDraftId(null);
    setEditing(null);
  };

  const saveDraft = useMutation({
    mutationFn: () => apiRequest(draftId ? `/purchases/drafts/${draftId}` : "/purchases/drafts", {
      method: "PUT",
      body: {
        supplierId: selectedSupplier?.id,
        supplier: selectedSupplier?.name ?? supplierQuery,
        invoiceNumber,
        notes,
        items: cart.map(({ product, quantity, cost, profitPercentage }) => ({
          productId: product.id,
          quantity,
          cost,
          profitPercentage: admin ? profitPercentage : undefined,
        })),
      },
    }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["purchase-drafts"] });
      closeCreateModal();
      setTab("drafts");
      toast.success("Compra guardada en Pendientes.");
    },
    onError: (error) => toast.error(error.message),
  });

  const openDraft = useMutation({
    mutationFn: async (draft: PurchaseDraftRow) => {
      const [supplierList, products] = await Promise.all([
        queryClient.fetchQuery({ queryKey: ["suppliers"], queryFn: ({ signal }) => getSuppliers(signal) }),
        queryClient.fetchQuery({ queryKey: ["products"], queryFn: ({ signal }) => getProducts(signal) }),
      ]);
      const items = draft.items.map((item) => {
        const product = products.find((entry) => entry.id === item.productId);
        if (!product) throw new Error("Hay productos del borrador que ya no están en el catálogo.");
        return { product, quantity: item.quantity, cost: String(item.cost), profitPercentage: String(item.profitPercentage ?? product.profitPercentage) };
      });
      return { draft, items, supplier: supplierList.find((entry) => entry.id === draft.supplierId && !entry.inactive) ?? null };
    },
    onSuccess: ({ draft, items, supplier }) => {
      setDraftId(draft.id);
      setInvoiceNumber(draft.invoiceNumber);
      setNotes(draft.notes);
      setSelectedSupplier(supplier);
      setSupplierQuery(draft.supplier);
      setCart(items);
      setCreating(true);
    },
    onError: (error) => toast.error(error.message),
  });

  const openEdit = useMutation({
    mutationFn: async (id: string) => {
      const [detail, supplierList, products] = await Promise.all([
        queryClient.fetchQuery({
          queryKey: ["purchase", "local", id],
          queryFn: ({ signal }) => apiRequest<LocalPurchaseDetail>(`/purchases/${id}?source=local`, { signal }),
        }),
        queryClient.fetchQuery({ queryKey: ["suppliers"], queryFn: ({ signal }) => getSuppliers(signal) }),
        queryClient.fetchQuery({ queryKey: ["products"], queryFn: ({ signal }) => getProducts(signal) }),
      ]);
      const items = detail.items.map((item): PurchaseCartItem => {
        const product = products.find((entry) => entry.id === item.productId._id);
        return {
          product: product ?? {
            id: item.productId._id,
            name: item.productId.name ?? "Producto no disponible",
            barcode: item.productId.barcode,
            cost: item.cost,
            price: 0,
            profitPercentage: 0,
            stock: 0,
            minimumStock: 0,
            soldCount: 0,
          },
          lineId: item._id,
          originalCost: item.cost,
          quantity: item.quantity,
          cost: String(item.cost),
          profitPercentage: String(product?.profitPercentage ?? 0),
          unavailable: !product,
        };
      });
      const supplier = supplierList.find((entry) => entry.id === detail.purchase.supplierId) ?? {
        id: detail.purchase.supplierId ?? "",
        name: detail.purchase.supplier,
        documentNumber: detail.supplierDetails?.documentNumber ?? "",
        phone: detail.supplierDetails?.phone ?? "",
        address: detail.supplierDetails?.address ?? "",
        email: detail.supplierDetails?.email ?? "",
        notes: "",
        inactive: true,
      };
      return { detail, items, supplier };
    },
    onSuccess: ({ detail, items, supplier }) => {
      setEditing(detail);
      setInvoiceNumber(detail.purchase.invoiceNumber ?? "");
      setNotes(detail.purchase.notes ?? "");
      setSelectedSupplier(supplier);
      setSupplierQuery(supplier.name);
      setCart(items);
      setSelected(null);
      setCreating(true);
    },
    onError: (error) => toast.error(error.message),
  });

  const create = useMutation({
    mutationFn: () =>
      apiRequest(editing ? `/purchases/${editing.purchase._id}` : draftId ? `/purchases/drafts/${draftId}/complete` : "/purchases", {
        method: editing ? "PUT" : "POST",
        body: {
          ...(editing ? { version: editing.purchase.__v ?? 0 } : {}),
          supplierId: selectedSupplier?.id || undefined,
          invoiceNumber: invoiceNumber.trim() || undefined,
          notes: notes.trim() || undefined,
          items: cart.map((item) => ({
            productId: item.product.id,
            quantity: item.quantity,
            cost: Number(item.cost),
            profitPercentage: !admin || Number(item.profitPercentage) === item.product.profitPercentage
              ? undefined
              : Number(item.profitPercentage),
          })),
        },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["purchases"] });
      void queryClient.invalidateQueries({ queryKey: ["supplier-purchases"] });
      void queryClient.invalidateQueries({ queryKey: ["products"] });
      if (editing) {
        void queryClient.invalidateQueries({ queryKey: ["purchase", "local", editing.purchase._id] });
        toast.success("Cambios guardados. Stock actualizado.");
      } else {
        void queryClient.invalidateQueries({ queryKey: ["purchase-drafts"] });
        toast.success("Compra registrada y catálogo actualizado.");
        setPage(1);
      }
      closeCreateModal();
      setTab("registered");
    },
    onError: (error) => toast.error(error.message),
  });

  const saving = create.isPending || saveDraft.isPending;
  const invoiceRequired = !editing || Boolean(editing.purchase.invoiceNumber);
  const formTitle = editing ? "Editar compra" : draftId ? "Continuar compra" : "Nueva compra";

  useUsbBarcodeScanner({
    enabled: creating && !saving && !isResolvingScan,
    onScan: (code) => {
      void handleBarcodeInput(code, "usb");
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || isResolvingScan) return;
    if (invoiceRequired && !invoiceNumber.trim()) {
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
      return (
        !Number.isSafeInteger(item.quantity) ||
        item.quantity <= 0 ||
        item.cost.trim() === "" ||
        !Number.isFinite(cost) ||
        cost < 0
      );
    });
    if (hasInvalidItem) {
      toast.error("Revisá las cantidades y los costos ingresados.");
      return;
    }
    if (admin && cart.some((item) => {
      const percentage = Number(item.profitPercentage);
      return item.profitPercentage.trim() === "" || !Number.isInteger(percentage) || percentage < -100;
    })) {
      toast.error("Ingresá un porcentaje de ganancia entero mayor o igual a -100 para cada producto.");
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
  const stockChanges = useMemo(() => {
    const changes = new Map<string, number>();
    for (const item of editing?.items ?? []) {
      const id = item.productId._id;
      changes.set(id, (changes.get(id) ?? 0) - item.quantity);
    }
    for (const item of cart) {
      const id = item.product.id;
      changes.set(id, (changes.get(id) ?? 0) + item.quantity);
    }
    return changes;
  }, [editing, cart]);

  return (
    <AppShell
      
      title="Compras"
      subtitle="Registrá compras y consultá los comprobantes anteriores."
    >
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2">
            <ShoppingBasket className="h-5 w-5" /> Compras
          </CardTitle>
          <Button disabled={openDraft.isPending || openEdit.isPending} onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" /> Nueva compra
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex gap-2 border-b border-[var(--border)]">
            <Button variant={tab === "registered" ? "default" : "ghost"} onClick={() => setTab("registered")}>Compras cargadas ({purchases.data?.total ?? 0})</Button>
            <Button variant={tab === "drafts" ? "default" : "ghost"} onClick={() => setTab("drafts")}><FileClock className="h-4 w-4" /> Pendientes ({drafts.data?.items.length ?? 0})</Button>
          </div>
          <p className="text-sm text-[var(--muted)]">
            Al confirmar una compra, las unidades se suman al stock. Los cambios de costo o ganancia actualizan el precio de venta.
          </p>
          <p className="text-sm text-[var(--muted)]">
            La orden de pago es un documento por el total del comprobante; no registra un pago efectivo.
          </p>
          {tab === "drafts" ? (
            drafts.isLoading ? <Skeleton className="h-16" /> : drafts.data?.items.length ? (
              <div className="space-y-2">
                {drafts.data.items.map(draft => (
                  <div key={draft.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4">
                    <div>
                      <p className="font-semibold">{draft.supplier || "Proveedor sin seleccionar"} · {draft.invoiceNumber || "Sin número de factura"}</p>
                      <p className="text-sm text-[var(--muted)]">{draft.items.length} productos · Guardado {new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short" }).format(new Date(draft.updatedAt))}</p>
                    </div>
                    <div className="flex gap-2">
                      <Button variant="outline" disabled={openDraft.isPending || openEdit.isPending} onClick={() => openDraft.mutate(draft)}>Continuar</Button>
                      <Button variant="ghost" onClick={async () => { await apiRequest(`/purchases/drafts/${draft.id}`, { method: "DELETE" }); void drafts.refetch(); }}>Eliminar</Button>
                    </div>
                  </div>
                ))}
              </div>
            ) : <p className="py-6 text-center text-sm text-[var(--muted)]">No hay compras pendientes de carga.</p>
          ) : <>
          <div className="grid gap-2 md:grid-cols-5"><div className="relative md:col-span-2"><Search className="absolute left-3 top-3 h-4 w-4 text-[var(--muted)]"/><Input className="pl-9" placeholder="Proveedor o número de factura" value={search} onChange={e => setSearch(e.target.value)} /></div><Input type="date" aria-label="Desde" value={dateFrom} onChange={e => setDateFrom(e.target.value)} /><Input type="date" aria-label="Hasta" value={dateTo} onChange={e => setDateTo(e.target.value)} /><select className="rounded-lg border bg-white px-3 text-sm" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}><option value="all">Todos los estados</option><option value="current">Vigentes</option><option value="cancelled">Anuladas</option><option value="payment-pending">Falta orden de pago</option></select></div>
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
                  {purchases.data?.items.filter(row => { const q = normalizeSearchText(search); const date = row.date.slice(0,10); return (!q || matchesSearchTokens(q, row.supplier, row.number ?? "", row.document ?? "")) && (!dateFrom || date >= dateFrom) && (!dateTo || date <= dateTo) && (statusFilter === "all" || statusFilter === "cancelled" && row.cancelled || statusFilter === "current" && !row.cancelled || statusFilter === "payment-pending" && row.hasPaymentOrder === false); }).map((row) => (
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
                          <Badge variant={row.hasPaymentOrder === true ? "success" : row.hasPaymentOrder === false ? "destructive" : "outline"}>
                            {row.hasPaymentOrder === true ? "Orden de pago asociada"
                              : row.hasPaymentOrder === false ? "Falta orden de pago"
                              : "No se pudo verificar"}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="space-x-2 whitespace-nowrap text-right">
                        <Button size="sm" variant="outline" disabled={openEdit.isPending || openDraft.isPending} onClick={() => setSelected(row)}>
                          <Eye className="h-4 w-4" /> Ver
                        </Button>
                        {row.source === "local" && (
                          <Button size="sm" variant="outline" disabled={openEdit.isPending || openDraft.isPending} onClick={() => openEdit.mutate(row.id)}>
                            <Pencil className="h-4 w-4" /> Editar
                          </Button>
                        )}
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
          </>}
        </CardContent>
      </Card>

      {creating && (
        <Modal
          label={formTitle}
          onClose={() => {
            if (!saving && !isResolvingScan) closeCreateModal();
          }}
        >
          <ModalPanel className="max-w-5xl">
            <form onSubmit={submit} className="flex flex-col">
              <fieldset disabled={saving} className="flex min-w-0 flex-col">
              <div className="flex items-start justify-between gap-3 border-b px-4 py-4 sm:px-6">
                <div>
                  <h2 className="text-xl font-semibold">{formTitle}</h2>
                  <p className="mt-1 text-sm text-[var(--muted)]">
                    {editing ? "Actualizá los productos y las cantidades recibidas." : "Seleccioná el proveedor y agregá los productos de la compra."}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={saving || isResolvingScan}
                  onClick={closeCreateModal}
                  aria-label="Cerrar formulario de compra"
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
                <Input id="invoice-number" value={invoiceNumber} onChange={(event) => setInvoiceNumber(event.target.value)} required={invoiceRequired} maxLength={100} placeholder="Ingresá el número de factura" />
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
                        const lineKey = item.lineId ?? item.product.id;
                        const unitCost = Number(item.cost);
                        const percentage = Number(item.profitPercentage);
                        const validCost = item.cost.trim() !== "" && Number.isFinite(unitCost) && unitCost >= 0;
                        const validPricing = validCost
                          && item.profitPercentage.trim() !== "" && Number.isInteger(percentage) && percentage >= -100;
                        const changedPercentage = percentage !== item.product.profitPercentage;
                        const shouldUpdatePricing = item.originalCost === undefined || unitCost !== item.originalCost || changedPercentage;
                        const shouldReprice = shouldUpdatePricing && (unitCost !== item.product.cost
                          || (unitCost > 0 && changedPercentage));
                        const unitPrice = shouldReprice
                          ? Number((unitCost * (1 + percentage / 100)).toFixed(2))
                          : item.product.price;
                        const priceChanged = unitPrice !== item.product.price;
                        const lineTotal =
                          item.quantity * (Number.isFinite(unitCost) ? unitCost : 0);

                        return (
                          <div
                            key={lineKey}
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
                                    {item.product.barcode || "Sin código"}
                                    {item.unavailable
                                      ? " · Fuera del catálogo"
                                      : ` · Stock actual: ${item.product.stock} · Al guardar: ${item.product.stock + (stockChanges.get(item.product.id) ?? 0)}`}
                                  </p>
                                </div>
                              </div>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                aria-label={`Quitar ${item.product.name}`}
                                onClick={() => removeCartItem(lineKey)}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>

                            <div className="mt-3 grid gap-3 sm:grid-cols-3">
                              <div className="space-y-1">
                                <Label htmlFor={`qty-${lineKey}`} className="text-xs">
                                  Cantidad
                                </Label>
                                <div className="flex items-center gap-1 rounded-xl border border-[var(--border)] bg-white p-1">
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    className="h-7 w-7 rounded-lg"
                                    aria-label={`Restar ${item.product.name}`}
                                    disabled={item.unavailable || item.quantity <= 1}
                                    onClick={() =>
                                      updateCartItem(lineKey, {
                                        quantity: Math.max(1, item.quantity - 1),
                                      })
                                    }
                                  >
                                    <Minus className="h-3.5 w-3.5" />
                                  </Button>
                                  <Input
                                    id={`qty-${lineKey}`}
                                    type="number"
                                    min={1}
                                    step={1}
                                    disabled={item.unavailable}
                                    value={item.quantity}
                                    onKeyDown={finishItemEdit}
                                    onChange={(event) => {
                                      const parsed = Number(event.target.value);
                                      if (Number.isSafeInteger(parsed) && parsed > 0) {
                                        updateCartItem(lineKey, { quantity: parsed });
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
                                    disabled={item.unavailable}
                                    onClick={() =>
                                      updateCartItem(lineKey, {
                                        quantity: item.quantity + 1,
                                      })
                                    }
                                  >
                                    <Plus className="h-3.5 w-3.5" />
                                  </Button>
                                </div>
                              </div>

                              <div className="space-y-1">
                                <Label htmlFor={`cost-${lineKey}`} className="text-xs">
                                  Costo unitario
                                </Label>
                                <Input
                                  id={`cost-${lineKey}`}
                                  type="number"
                                  min={0}
                                  step={editing ? "any" : 0.01}
                                  required
                                  disabled={item.unavailable}
                                  value={item.cost}
                                  onKeyDown={finishItemEdit}
                                  onChange={(event) => updateCartItem(lineKey, {
                                    cost: event.target.value,
                                  })}
                                />
                                {!item.unavailable && validCost && (
                                  <p className="text-xs text-[var(--muted)]">
                                    Costo con IVA (21%): {formatCurrency(unitCost * 1.21)}
                                  </p>
                                )}
                              </div>

                              {admin && <div className="space-y-1">
                                <Label htmlFor={`profit-${lineKey}`} className="text-xs">
                                  Ganancia sobre costo (%)
                                </Label>
                                <Input
                                  id={`profit-${lineKey}`}
                                  type="number"
                                  min={-100}
                                  step={1}
                                  required
                                  disabled={item.unavailable}
                                  value={item.profitPercentage}
                                  onKeyDown={finishItemEdit}
                                  onChange={(event) => updateCartItem(lineKey, {
                                    profitPercentage: event.target.value,
                                  })}
                                />
                                {!item.unavailable && validPricing && Number.isFinite(unitPrice) && (
                                  <p className={priceChanged ? "text-xs font-medium text-amber-700" : "text-xs text-[var(--muted)]"}>
                                    {priceChanged ? "Nuevo precio de venta" : "Precio de venta actual"}: {formatCurrency(unitPrice)}
                                    {priceChanged && ` (antes ${formatCurrency(item.product.price)})`}
                                  </p>
                                )}
                              </div>}
                            </div>

                            <div className="mt-2.5 flex justify-end">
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
                    {cartUnits} {cartUnits === 1 ? "unidad" : "unidades"} {editing ? "en la compra" : "para ingresar al stock"}
                  </p>
                  <p className="text-xl font-semibold tabular-nums">
                    Total: {formatCurrency(cartTotal)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={saving || isResolvingScan}
                    onClick={closeCreateModal}
                  >
                    Cancelar
                  </Button>
                  {!editing && <Button
                    type="button"
                    variant="outline"
                    disabled={saving || isResolvingScan}
                    onClick={() => saveDraft.mutate()}
                  >
                    {saveDraft.isPending ? "Guardando..." : "Guardar y continuar luego"}
                  </Button>}
                  <Button
                    type="submit"
                    disabled={
                      saving ||
                      isResolvingScan ||
                      suppliers.isLoading ||
                      productsQuery.isLoading ||
                      suppliers.isError ||
                      productsQuery.isError
                    }
                  >
                    {create.isPending ? "Guardando..." : editing ? "Guardar cambios" : "Guardar y terminar"}
                  </Button>
                </div>
              </div>
              </fieldset>
            </form>
          </ModalPanel>
        </Modal>
      )}

      {selected && (
        <PurchaseDetailModal
          selected={selected}
          onClose={() => setSelected(null)}
          onEdit={selected.source === "local" ? () => openEdit.mutate(selected.id) : undefined}
          isOpeningEditor={openEdit.isPending}
        />
      )}
    </AppShell>
  );
}
