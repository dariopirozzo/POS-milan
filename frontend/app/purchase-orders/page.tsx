"use client";
import { excelTable, excelDate } from "@/lib/excel";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardList, FileSpreadsheet, Trash2, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/layout/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createPurchaseOrder, deletePurchaseOrder, getPurchaseOrders } from "@/lib/api/purchase-orders";

const dateFormatter = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" });

export default function PurchaseOrdersPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const orders = useQuery({ queryKey: ["purchase-orders"], queryFn: ({ signal }) => getPurchaseOrders(signal) });

  const upload = useMutation({
    mutationFn: createPurchaseOrder,
    onMutate: () => setUploadError(null),
    onSuccess: (order) => {
      void queryClient.invalidateQueries({ queryKey: ["purchase-orders"] });
      router.push(`/purchase-orders/${order.id}`);
    },
    onError: (error) => setUploadError(error.message),
  });
  const remove = useMutation({
    mutationFn: deletePurchaseOrder,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["purchase-orders"] });
      toast.success("Pedido eliminado.");
    },
    onError: (error) => toast.error(error.message),
  });

  return (
    <AppShell
      excelExport={{
        fileName: "pedidos",
        disabled: orders.isPending || orders.isError,
        sheets: () => [
          excelTable("Pedidos", orders.data?.items ?? [], [
            ["ID", (o) => o.id],
            ["Archivo", (o) => o.fileName],
            ["Lista", (o) => o.list.label],
            ["Vigencia", (o) => o.list.validity],
            ["Renglones pedidos", (o) => o.orderedLines],
            ["Cantidades previas", (o) => o.preloadedCount],
            ["Creado", (o) => excelDate(o.createdAt)],
            ["Actualizado", (o) => excelDate(o.updatedAt)],
          ]),
        ],
      }}
      title="Pedidos"
      subtitle="Armá pedidos a proveedores sobre su propio archivo de Excel."
    >
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2"><ClipboardList className="h-5 w-5" /> Pedidos a proveedores</CardTitle>
          <div>
            <input
              ref={fileInput}
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              aria-label="Archivo de Excel del proveedor"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) upload.mutate(file);
              }}
            />
            <Button onClick={() => fileInput.current?.click()} disabled={upload.isPending}>
              <Upload className="h-4 w-4" /> {upload.isPending ? "Leyendo archivo..." : "Nuevo pedido"}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-[var(--muted)]">
            Subí el .xlsx que te envía el proveedor, cargá las cantidades y descargá el mismo archivo listo para enviar por email.
            Crear un pedido no registra una compra ni mueve el stock.
          </p>
          {uploadError && (
            <div role="alert" className="rounded-xl border border-[var(--danger)]/40 bg-[rgba(212,61,51,0.08)] p-4 text-sm text-[var(--danger)]">
              {uploadError}
            </div>
          )}
          {orders.isLoading ? <p>Cargando pedidos...</p> : orders.isError ? <p role="alert">No se pudieron cargar los pedidos.</p> : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Archivo</TableHead>
                    <TableHead>Lista</TableHead>
                    <TableHead>Renglones pedidos</TableHead>
                    <TableHead>Última edición</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {orders.data?.items.map((order) => (
                    <TableRow key={order.id}>
                      <TableCell className="max-w-xs break-words font-medium">
                        <span className="inline-flex items-center gap-2"><FileSpreadsheet className="h-4 w-4 shrink-0 text-[var(--primary-strong)]" /> {order.fileName}</span>
                      </TableCell>
                      <TableCell className="text-sm">{[order.list.label, order.list.validity].filter(Boolean).join(" · ") || "—"}</TableCell>
                      <TableCell>
                        {order.baseline === "undecided"
                          ? <Badge variant="warning">{order.preloadedCount} con cantidades previas</Badge>
                          : <span className="tabular-nums">{order.orderedLines}</span>}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm">{dateFormatter.format(new Date(order.updatedAt))}</TableCell>
                      <TableCell className="space-x-2 whitespace-nowrap text-right">
                        <Button size="sm" variant="outline" onClick={() => router.push(`/purchase-orders/${order.id}`)}>Abrir</Button>
                        <Button
                          size="sm"
                          variant="outline"
                          aria-label={`Eliminar el pedido ${order.fileName}`}
                          disabled={remove.isPending}
                          onClick={() => {
                            if (window.confirm(`¿Eliminar el borrador de "${order.fileName}"? El archivo del proveedor no se modifica.`)) remove.mutate(order.id);
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {!orders.data?.items.length && <p className="py-6 text-center text-sm text-[var(--muted)]">Todavía no hay pedidos. Subí el Excel de un proveedor para empezar.</p>}
            </div>
          )}
        </CardContent>
      </Card>
    </AppShell>
  );
}
