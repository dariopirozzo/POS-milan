"use client";
import { ExcelExport } from "@/components/ui/excel-export";
import { excelFields, excelTable, excelDate } from "@/lib/excel";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal, ModalPanel } from "@/components/ui/modal";
import { apiRequest } from "@/lib/api/client";
import type { Customer } from "@/lib/api/types";
import { formatCurrency } from "@/lib/utils";

const sourceFields = {
  Codigo: "Código DSI", CondicionIVA: "Condición de IVA", Domicilio: "Domicilio DSI",
  Localidad: "Localidad", Provincia: "Provincia", CodPostal: "Código postal",
  Telefono: "Teléfono DSI", Celular: "Celular", Email: "Email DSI",
  CondicionVenta: "Condición de venta", ListaPrecios: "Lista de precios",
  Vendedor: "Vendedor", Transporte: "Transporte", Zona: "Zona", Cabecera: "Cabecera",
  ClasificacionCredito: "Clasificación de crédito", Credito: "Crédito registrado",
  Descuento: "Descuento (%)", PorFacturacion: "Facturación (%)", ObsFacturacion: "Observaciones de facturación",
  CondIIBB: "Condición IIBB", FecNacimiento: "Nacimiento", FechaAlta: "Alta DSI",
  UserAlta: "Operador de alta", FechaBaja: "Baja DSI", UserBaja: "Operador de baja",
};

type RecordDSI = {
  IdMovimiento: number;
  Numero: string;
  Fecha: string;
  comprobante?: string;
  FechaBaja?: string;
  ImpTotal: number;
  Signo: number;
  collected?: number;
  credited?: number;
  difference?: number;
  detalle?: { Renglon: number; CodArticulo: string; Descripcion?: string; Cantidad: number; ImpUnitario: number }[];
  imputaciones?: { IdImputacion: number; Tipo: string; Importe: number }[];
  pagos?: { Item: number; Tipo: string; Importe: number }[];
};

export function DsiCustomerHistory({ customer, onClose }: { customer: Customer; onClose?: () => void }) {
  const [series, setSeries] = useState<"ventas" | "recibos">("ventas");
  const [pages, setPages] = useState<(number | null)[]>([null]);
  const before = pages[pages.length - 1];
  const query = useQuery({
    queryKey: ["customers", "dsi", customer.id, series, before],
    queryFn: ({ signal }) => apiRequest<{
      profile: Record<string, string | number> | null;
      count: number;
      items: RecordDSI[];
      next: number | null;
    }>(`/customers/${customer.id}/dsi?series=${series}${before === null ? "" : "&before=" + before}`, { signal }),
  });
  const next = query.data?.next;
  const exportSheets = async () => {
    const records: RecordDSI[] = [];
    let cursor: number | null = null;
    const seen = new Set<number>();
    do {
      const result: { items: RecordDSI[]; next: number | null } = await apiRequest(
        `/customers/${customer.id}/dsi?series=${series}${cursor === null ? "" : "&before=" + cursor}`,
      );
      records.push(...result.items);
      cursor = result.next;
      if (cursor !== null && seen.has(cursor)) throw new Error("El historial cambió durante la exportación");
      if (cursor !== null) seen.add(cursor);
    } while (cursor !== null);
    return [
      excelFields("Ficha DSI", Object.fromEntries(Object.entries(sourceFields).map(([field, label]) => [label, query.data?.profile?.[field] ?? null]))),
      excelTable(series === "ventas" ? "Ventas y créditos DSI" : "Recibos DSI", records, [
        ["Número", r => String(r.Numero)], ["Fecha", r => excelDate(r.Fecha)], ["Comprobante", r => r.comprobante],
        ["Estado", r => r.FechaBaja ? "Anulado" : "Vigente"], ["Signo", r => r.Signo], ["Importe", r => r.ImpTotal],
        ["Cobrado", r => r.collected], ["Acreditado", r => r.credited], ["Diferencia", r => r.difference],
      ]),
    ];
  };

  return (
    <div className="space-y-4">
        <ExcelExport
          options={{
            fileName: "cliente-dsi",
            disabled: query.isPending || query.isError,
            sheets: exportSheets,
          }}
        />
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold">{customer.name}</h2>
            <p className="text-sm text-[var(--muted)]">DSI #{customer.dsiId}{customer.inactive ? " · Baja" : ""}</p>
          </div>
          {onClose && <Button variant="ghost" size="icon" onClick={onClose} aria-label="Cerrar"><X className="h-5 w-5" /></Button>}
        </div>
        {query.isLoading && <p>Cargando ficha…</p>}
        {query.isError && <p>No se pudo cargar la ficha. <button onClick={() => query.refetch()}>Reintentar</button></p>}
        {query.data?.profile && (
          <dl className="grid grid-cols-1 gap-3 rounded-xl border p-3 text-sm sm:grid-cols-2">
            {Object.entries(sourceFields).map(([key, label]) => {
              const value = query.data.profile?.[key];
              return value == null || value === "" ? null : (
                <div key={key}><dt className="text-[var(--muted)]">{label}</dt><dd>{value}</dd></div>
              );
            })}
          </dl>
        )}
        <div className="flex flex-wrap gap-2">
          {(["ventas", "recibos"] as const).map(section => (
            <Button key={section} variant={series === section ? "default" : "outline"} aria-pressed={series === section}
              onClick={() => { setSeries(section); setPages([null]); }}>
              {section === "ventas" ? "Ventas y créditos" : "Recibos"}
            </Button>
          ))}
        </div>
        {query.data && <p className="text-sm">{query.data.count} comprobantes asociados</p>}
        {query.data?.items.map(record => (
          <details key={record.IdMovimiento} className="rounded-lg border p-3 text-sm">
            <summary className="cursor-pointer">
              {record.Fecha} · {record.comprobante ?? "Recibo"} {record.Numero} · {formatCurrency(record.ImpTotal)}
              {record.FechaBaja && " · Anulado"}
            </summary>
            {record.difference !== undefined && (
              <p className="my-2">
                Cobros aplicados {formatCurrency(record.collected ?? 0)} · Créditos aplicados {formatCurrency(record.credited ?? 0)}
                {" · "}Diferencia histórica {formatCurrency(record.difference)}
              </p>
            )}
            {record.detalle?.map(line => <p key={line.Renglon}>{line.Cantidad} × {line.Descripcion || line.CodArticulo} · {formatCurrency(line.ImpUnitario)} unitario DSI</p>)}
            {record.imputaciones?.map(link => <p key={link.Tipo + link.IdImputacion}>{link.Tipo === "P" ? "Recibo" : "Crédito"} #{link.IdImputacion} · {formatCurrency(link.Importe)}</p>)}
            {record.pagos?.map(payment => <p key={payment.Item}>{payment.Tipo} · {formatCurrency(payment.Importe)}</p>)}
          </details>
        ))}
        {(pages.length > 1 || next != null) && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={pages.length === 1} onClick={() => setPages(p => p.slice(0, -1))}>Anterior</Button>
            <Button variant="outline" disabled={next == null} onClick={() => next != null && setPages(p => [...p, next])}>Siguiente</Button>
          </div>
        )}
    </div>
  );
}

export function DsiCustomerDetail({ customer, onClose }: { customer: Customer; onClose: () => void }) {
  return (
    <Modal label="Detalle del cliente" onClose={onClose}>
      <ModalPanel className="max-w-3xl p-4 sm:p-6">
        <DsiCustomerHistory customer={customer} onClose={onClose} />
      </ModalPanel>
    </Modal>
  );
}
