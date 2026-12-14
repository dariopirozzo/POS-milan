"use client";

import { useQuery } from "@tanstack/react-query";
import { Search, Wallet } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { Customer } from "@/lib/api";
import { apiRequest } from "@/lib/api/client";
import { formatCurrency } from "@/lib/utils";

type OutstandingSale = {
  id: string;
  customerId: string;
  customerName: string;
  displayNumber: string;
  createdAt: string | null;
  balance: number;
  hasPayments: boolean;
};

const date = new Intl.DateTimeFormat("es-AR", {
  day: "2-digit", month: "short", year: "numeric", timeZone: "America/Argentina/Buenos_Aires",
});

export function OutstandingSales({ customers, onOpen }: {
  customers: Customer[];
  onOpen: (customer: Customer, saleId: string) => void;
}) {
  const [search, setSearch] = useState("");
  const query = useQuery({
    queryKey: ["customers", "outstanding-sales"],
    queryFn: ({ signal }) => apiRequest<OutstandingSale[]>("/customers/outstanding-sales", { signal }),
    refetchOnWindowFocus: true,
  });
  const byId = new Map(customers.map(customer => [customer.id, customer]));
  const term = search.trim().toLowerCase();
  const sales = (query.data ?? []).filter(sale =>
    sale.customerName.toLowerCase().includes(term) || sale.displayNumber.toLowerCase().includes(term.replace(/^#/, "")),
  );

  return (
    <Card className="@container border-[var(--whole-wheat)]">
      <CardHeader className="gap-4 p-4 sm:p-6">
        <div className="flex items-center gap-3">
          <span className="rounded-xl bg-[var(--eucalyptus-soft)] p-2.5 text-[var(--success)]"><Wallet className="size-5" /></span>
          <div>
            <CardTitle>Ventas pendientes de cobro</CardTitle>
            <CardDescription className="mt-1">Todos los períodos · Las deudas más antiguas aparecen primero.</CardDescription>
          </div>
        </div>
        <div className="relative">
          <Search className="absolute left-4 top-1/2 size-4 -translate-y-1/2 text-[var(--muted)]" />
          <Input className="pl-11" value={search} onChange={event => setSearch(event.target.value)}
            aria-label="Buscar deuda" placeholder="Buscar por cliente o número de venta" />
        </div>
      </CardHeader>
      <CardContent className="px-4 pb-4 sm:px-6 sm:pb-6">
        {query.isPending ? <Skeleton className="h-28" /> : query.isError ? (
          <p role="alert">No se pudieron consultar los saldos. <Button variant="outline" size="sm" onClick={() => query.refetch()}>Reintentar</Button></p>
        ) : !sales.length ? (
          <p className="rounded-2xl border border-dashed p-8 text-center text-sm">
            {term ? "No hay deudas que coincidan con la búsqueda." : "No hay ventas pendientes de cobro."}
          </p>
        ) : (
          <div className="divide-y overflow-hidden rounded-2xl border">
            {sales.map(sale => {
              const customer = byId.get(sale.customerId);
              return (
                <article key={sale.id} className="grid items-center gap-3 p-4 text-sm @[670px]:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
                  <div>
                    <p className="font-bold [overflow-wrap:anywhere]">{sale.customerName}</p>
                    <p className="mt-1 text-xs text-[var(--muted)]">
                      {sale.id.startsWith("dsi-") ? "Comprobante DSI" : "Venta"} #{sale.displayNumber}
                      {sale.createdAt && ` · ${date.format(new Date(sale.createdAt))}`}
                    </p>
                  </div>
                  <span className="text-[var(--muted)]">{sale.hasPayments ? "Pago parcial" : "Sin pagos"}</span>
                  <div className="flex items-center justify-between gap-3 @[670px]:min-w-36 @[670px]:flex-col @[670px]:items-end @[670px]:gap-1">
                    <span className="text-xs text-[var(--muted)]">Saldo deudor</span>
                    <Badge variant="destructive" className="whitespace-nowrap tabular-nums">{formatCurrency(-sale.balance)}</Badge>
                  </div>
                  <Button size="sm" variant="outline" disabled={!customer} onClick={() => customer && onOpen(customer, sale.id)}>
                    Ver cuenta
                  </Button>
                </article>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
