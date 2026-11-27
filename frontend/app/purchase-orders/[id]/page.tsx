"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { OrderEditor } from "@/components/purchase-orders/order-editor";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { LoadingState } from "@/components/ui/spinner";
import { choosePurchaseOrderBaseline, getPurchaseOrder, type PurchaseOrder } from "@/lib/api/purchase-orders";

export default function PurchaseOrderPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const queryKey = ["purchase-order", id];
  // The editor owns the quantities while it is open, so the server copy is never refetched underneath it.
  const order = useQuery({
    queryKey, queryFn: ({ signal }) => getPurchaseOrder(id, signal),
    staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, retry: false,
  });
  const choose = useMutation({
    mutationFn: (mode: "keep" | "empty") => choosePurchaseOrderBaseline(id, mode),
    onSuccess: (updated) => {
      queryClient.setQueryData<PurchaseOrder>(queryKey, updated);
      void queryClient.invalidateQueries({ queryKey: ["purchase-orders"] });
    },
  });

  return (
    <AppShell title="Pedido" subtitle="Cargá las cantidades y descargá el Excel actualizado.">
      {order.isLoading ? <LoadingState label="Abriendo el pedido..." /> : order.isError || !order.data ? (
        <Card><CardContent className="space-y-3 p-6">
          <p role="alert">{order.error?.message ?? "No se pudo abrir el pedido."}</p>
          <Button variant="outline" asChild><Link href="/purchase-orders">Volver a pedidos</Link></Button>
        </CardContent></Card>
      ) : (
        <div className="space-y-4">
          {order.data.baseline === "undecided" ? (
            <Card><CardContent className="space-y-3 p-6">
              <h2 className="text-lg font-semibold">¿Cómo querés empezar el pedido?</h2>
              <p className="break-words text-sm font-medium">{order.data.fileName}</p>
              <p className="text-sm text-[var(--muted)]">
                Encontramos {order.data.preloadedCount} renglones con algo cargado en la columna de pedido. Elegí cómo seguir:
                si empezás vacío, esas cantidades también se borran del Excel que descargues.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button disabled={choose.isPending} onClick={() => choose.mutate("keep")}>Continuar con estas cantidades</Button>
                <Button variant="outline" disabled={choose.isPending} onClick={() => choose.mutate("empty")}>Empezar un pedido vacío</Button>
              </div>
              {choose.isPending && <p role="status">Abriendo el editor...</p>}
              {choose.isError && <p role="alert" className="text-sm text-[var(--danger)]">{choose.error.message}</p>}
            </CardContent></Card>
          ) : (
            <OrderEditor key={order.data.id} order={order.data} />
          )}
        </div>
      )}
    </AppShell>
  );
}
