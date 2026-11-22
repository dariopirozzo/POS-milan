"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api/client";
import { formatCurrency } from "@/lib/utils";
import { Button } from "@/components/ui/button";

type Shift = { Id: number; Usuario: string; Apertura: string; Cierre?: string; AperturaCaja: number; CierreCaja?: number };
type Receipt = {
  IdMovimiento: number; Fecha: string; Numero: string; comprobante: string;
  Signo: number; ImpTotal: number; FechaBaja?: string;
  detalle?: { CodArticulo: string; Descripcion?: string; Cantidad: number; ImpUnitario: number }[];
  imputaciones?: { IdImputacion: number; Tipo: string; Importe: number }[];
};

export function DsiHistory({ stage }: { stage: "ventas" | "cajas" }) {
  const [open, setOpen] = useState(false);
  const [pages, setPages] = useState<(number | null)[]>([null]);
  const before = pages[pages.length - 1];
  const query = useQuery({
    queryKey: ["dsi-history", stage, before],
    queryFn: ({ signal }) => apiRequest<{ imported: boolean; items: (Shift | Receipt)[]; next: number | null }>(
      `/dsi-history/${stage}${before === null ? "" : "?before=" + before}`, { signal }),
    enabled: open,
  });
  const next = query.data?.next;
  return (
    <details className="mb-4 rounded-xl border bg-white p-4" onToggle={e => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer font-semibold">Historial DSI · {stage === "ventas" ? "Ventas" : "Aperturas y cierres"}</summary>
      {open && <div className="mt-3 space-y-2 text-sm">
        {query.isLoading && <p>Cargando historial…</p>}
        {query.isError && <p>No se pudo cargar el historial. <button onClick={() => query.refetch()}>Reintentar</button></p>}
        {query.data && !query.data.imported && <p>Este módulo está pendiente de importación.</p>}
        {query.data?.items.map(row => "IdMovimiento" in row ? (
          <details key={row.IdMovimiento} className="rounded-lg border p-3">
            <summary className="cursor-pointer break-words">{row.Fecha} · {row.comprobante} {row.Numero} · {formatCurrency(row.Signo * row.ImpTotal)} {row.FechaBaja && "· Anulada"}</summary>
            <ul className="mt-2 space-y-1">{row.detalle?.map((line, i) => <li key={i}>{line.Cantidad} × {line.Descripcion || line.CodArticulo} · Unitario DSI {formatCurrency(line.ImpUnitario)}</li>)}</ul>
            {row.imputaciones?.map(link => <p key={link.Tipo + link.IdImputacion}>{link.Tipo === "P" ? "Recibo" : "Crédito"} #{link.IdImputacion} · {formatCurrency(link.Importe)}</p>)}
          </details>
        ) : (
          <div key={row.Id} className="rounded-lg border p-3">
            <strong>Turno {row.Id} · {row.Usuario}</strong>
            <p>Apertura {row.Apertura.replace("T", " ")} · {formatCurrency(row.AperturaCaja)}</p>
            <p>{row.Cierre ? "Cierre " + row.Cierre.replace("T", " ") : "Sin cierre registrado"} {row.CierreCaja != null && "· " + formatCurrency(row.CierreCaja)}</p>
          </div>
        ))}
        {(pages.length > 1 || next != null) && <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={pages.length === 1} onClick={() => setPages(p => p.slice(0, -1))}>Anterior</Button>
          <Button variant="outline" disabled={next == null} onClick={() => next != null && setPages(p => [...p, next])}>Siguiente</Button>
        </div>}
      </div>}
    </details>
  );
}
