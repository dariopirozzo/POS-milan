"use client";
import { ExcelExport } from "@/components/ui/excel-export";
import { excelTable, excelDate } from "@/lib/excel";
import { supplierSheet } from "@/lib/excel-sheets";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, Pencil, Plus, Search, Truck } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/layout/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal, ModalPanel } from "@/components/ui/modal";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { PurchaseDetailModal } from "@/components/purchases/purchase-detail-modal";
import { PaymentOrderModal, type PaymentOrder } from "@/components/purchases/payment-order-modal";
import { formatCurrency } from "@/lib/utils";
import { getSupplierPurchases, getSuppliers, saveSupplier, type Supplier, type SupplierInput, type SupplierPurchase } from "@/lib/api/suppliers";

const empty: SupplierInput = { name: "", email: "", phone: "", documentNumber: "", address: "", notes: "", inactive: false };

export default function SuppliersPage() {
  const queryClient = useQueryClient();
  const suppliers = useQuery({ queryKey: ["suppliers"], queryFn: ({ signal }) => getSuppliers(signal) });
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<string | null | undefined>(undefined);
  const [viewing, setViewing] = useState<Supplier | null>(null);
  const [purchase, setPurchase] = useState<SupplierPurchase | null>(null);
  const [paymentOrder, setPaymentOrder] = useState<PaymentOrder | null>(null);
  const purchases = useQuery({
    queryKey: ["supplier-purchases", viewing?.id],
    queryFn: ({ signal }) => getSupplierPurchases(viewing!.id, signal),
    enabled: viewing !== null,
  });
  const [form, setForm] = useState<SupplierInput>(empty);
  const save = useMutation({
    mutationFn: () => saveSupplier(form, editing ?? undefined),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["suppliers"] });
      toast.success("Proveedor guardado.");
      setEditing(undefined);
    },
    onError: (error) => toast.error(error.message),
  });
  function open(supplier?: Supplier) {
    setForm(supplier ? {
      name: supplier.name, email: supplier.email ?? "", phone: supplier.phone ?? "",
      documentNumber: supplier.documentNumber ?? "", address: supplier.address ?? "",
      notes: supplier.notes ?? "", inactive: supplier.inactive,
    } : empty);
    setEditing(supplier?.id ?? null);
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate();
  }
  const filtered = (suppliers.data ?? []).filter((supplier) =>
    [supplier.name, supplier.documentNumber, supplier.phone].some(value => value?.toLowerCase().includes(search.trim().toLowerCase())),
  );
  return (
    <AppShell
      excelExport={{
        fileName: "proveedores",
        disabled: suppliers.isPending || suppliers.isError,
        sheets: () => [supplierSheet(filtered)],
      }}
      title="Proveedores"
      subtitle="Gestioná los proveedores de tu negocio."
    >
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2"><Truck className="h-5 w-5" /> Proveedores</CardTitle>
          <Button onClick={() => open()}><Plus className="h-4 w-4" /> Nuevo proveedor</Button>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="relative max-w-md"><Search className="absolute left-3 top-3 h-4 w-4 text-[var(--muted)]" /><Input className="pl-9" placeholder="Buscar por nombre, documento o teléfono" value={search} onChange={event => setSearch(event.target.value)} /></div>
          {suppliers.isLoading ? <p>Cargando proveedores...</p> : suppliers.isError ? <p role="alert">No se pudieron cargar los proveedores.</p> : (
            <div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Nombre</TableHead><TableHead>Documento</TableHead><TableHead>Contacto</TableHead><TableHead>Estado</TableHead><TableHead /></TableRow></TableHeader>
              <TableBody>{filtered.map(supplier => <TableRow key={supplier.id}><TableCell>{supplier.name}</TableCell><TableCell>{supplier.documentNumber || "—"}</TableCell><TableCell>{supplier.phone || supplier.email || "—"}</TableCell><TableCell><Badge variant={supplier.inactive ? "outline" : "success"}>{supplier.inactive ? "Inactivo" : "Activo"}</Badge></TableCell><TableCell className="space-x-2 whitespace-nowrap"><Button variant="outline" size="sm" onClick={() => setViewing(supplier)}><Eye className="h-4 w-4" /> Detalle</Button><Button variant="outline" size="sm" onClick={() => open(supplier)}><Pencil className="h-4 w-4" /> Editar</Button></TableCell></TableRow>)}</TableBody>
            </Table>{filtered.length === 0 && <p className="py-6 text-center text-sm text-[var(--muted)]">No hay proveedores para mostrar.</p>}</div>
          )}
        </CardContent>
      </Card>
      {viewing && !purchase && !paymentOrder && <Modal label="Detalle del proveedor" onClose={() => setViewing(null)}><ModalPanel className="max-w-4xl space-y-4 p-6">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-xl font-semibold">{viewing.name}</h2>
          <Button variant="outline" onClick={() => setViewing(null)}>Cerrar</Button>
        </div>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          {([["CUIT / documento", viewing.documentNumber], ["Teléfono", viewing.phone], ["Correo electrónico", viewing.email], ["Dirección", viewing.address]] as const).map(([label, value]) => <div key={label}><dt className="text-[var(--muted)]">{label}</dt><dd className="font-medium">{value || "—"}</dd></div>)}
          {viewing.notes && <div className="sm:col-span-2"><dt className="text-[var(--muted)]">Notas</dt><dd>{viewing.notes}</dd></div>}
        </dl>
        <ExcelExport
          options={{
            fileName: "detalle-proveedor",
            disabled: purchases.isPending || purchases.isError,
            sheets: () => [
              supplierSheet([viewing]),
              excelTable("Compras", purchases.data?.items ?? [], [
                ["Fecha", (p) => excelDate(p.date)],
                ["Comprobante", (p) => p.document],
                ["Número", (p) => p.number],
                ["Total", (p) => p.total],
                ["Estado", (p) => (p.cancelled ? "Anulada" : "Vigente")],
              ]),
              excelTable(
                "Órdenes de pago",
                (purchases.data?.items ?? []).flatMap((p) => p.paymentOrders ?? []),
                [
                  ["Número", (o) => o.number],
                  ["Fecha", (o) => excelDate(o.date)],
                  ["Comprobante", (o) => o.purchaseNumber],
                  ["Importe", (o) => o.amount],
                ],
              ),
            ],
          }}
        />
        <h3 className="font-semibold">Compras y órdenes de pago</h3>
        {purchases.isLoading ? <p>Cargando compras...</p> : purchases.isError ? <p role="alert">No se pudieron cargar las compras.</p> : (
          <div className="max-h-80 overflow-auto rounded-xl border border-[var(--border)]"><Table><TableHeader><TableRow><TableHead>Fecha</TableHead><TableHead>Comprobante</TableHead><TableHead>Importe</TableHead><TableHead>Orden de pago</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {purchases.data?.items.map(item => (
                <TableRow key={`${item.source}-${item.id}`}>
                  <TableCell>
                    {item.source === "dsi"
                      ? item.date.slice(0, 10).split("-").reverse().join("/")
                      : new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date(item.date))}
                  </TableCell>
                  <TableCell>
                    {item.document ? `${item.document} ${item.number ?? ""}`.trim() : "Compra"}{" "}
                    {item.cancelled && <Badge variant="outline">Anulado</Badge>}
                  </TableCell>
                  <TableCell className="font-semibold tabular-nums">{formatCurrency(item.total)}</TableCell>
                  <TableCell>
                    {item.paymentOrders?.length ? (
                      <div className="flex flex-wrap gap-2">
                        {item.paymentOrders.map(order => (
                          <Button key={order.id} size="sm" variant="outline" onClick={() => setPaymentOrder(order)}
                            aria-label={`Ver orden de pago ${order.number}`}>
                            {order.number}
                          </Button>
                        ))}
                      </div>
                    ) : item.cancelled ? "—" : (
                      <Badge variant="outline">
                        {item.paymentOrders ? "Falta orden de pago" : "No se pudo verificar"}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="outline" onClick={() => setPurchase(item)}>
                      <Eye className="h-4 w-4" /> Ver compra
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>{!purchases.data?.items.length && <p className="py-6 text-center text-sm text-[var(--muted)]">Este proveedor no tiene compras registradas.</p>}</div>
        )}
      </ModalPanel></Modal>}
      {purchase && <PurchaseDetailModal selected={purchase} onClose={() => setPurchase(null)} />}
      {paymentOrder && <PaymentOrderModal order={paymentOrder} onClose={() => setPaymentOrder(null)} />}
      {editing !== undefined && <Modal label={editing ? "Editar proveedor" : "Nuevo proveedor"} onClose={() => setEditing(undefined)}><ModalPanel className="max-w-2xl p-6">
        <form onSubmit={submit} className="space-y-4">
          <h2 className="text-xl font-semibold">{editing ? "Editar proveedor" : "Nuevo proveedor"}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {([["name", "Nombre o razón social"], ["documentNumber", "CUIT / documento"], ["phone", "Teléfono"], ["email", "Correo electrónico"], ["address", "Dirección"]] as const).map(([field, label]) => <div key={field} className="space-y-1"><Label htmlFor={field}>{label}</Label><Input id={field} type={field === "email" ? "email" : "text"} required={field === "name"} minLength={field === "name" ? 2 : undefined} value={form[field]} onChange={event => setForm({ ...form, [field]: event.target.value })} /></div>)}
          </div>
          <div className="space-y-1"><Label htmlFor="supplier-notes">Notas</Label><Textarea id="supplier-notes" value={form.notes} onChange={event => setForm({ ...form, notes: event.target.value })} /></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.inactive} onChange={event => setForm({ ...form, inactive: event.target.checked })} /> Proveedor inactivo</label>
          <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setEditing(undefined)}>Cancelar</Button><Button type="submit" disabled={save.isPending}>Guardar</Button></div>
        </form>
      </ModalPanel></Modal>}
    </AppShell>
  );
}
