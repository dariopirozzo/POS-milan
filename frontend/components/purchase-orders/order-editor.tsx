"use client";
import { ExcelExport } from "@/components/ui/excel-export";
import { excelTable } from "@/lib/excel";

import { AlertTriangle, ChevronLeft, ChevronRight, Download, Search, X } from "lucide-react";
import Link from "next/link";
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  downloadPurchaseOrder, savePurchaseOrderHeader, savePurchaseOrderQuantities,
  type PurchaseOrder, type PurchaseOrderRow,
} from "@/lib/api/purchase-orders";
import { lineAmount, parseQuantityInput, summarizeOrder } from "@/lib/purchase-orders/summary";
import { formatCurrency, normalizeSearchText } from "@/lib/utils";

const PAGE_SIZE = 100;
const SAVE_DELAY_MS = 500;
const BATCH_SIZE = 400;

type SaveState = "saved" | "saving" | "error";

const quantityLabel = (quantity: number, unit: PurchaseOrderRow["unit"]) =>
  `${quantity.toLocaleString("es-AR")} ${unit === "units" ? (quantity === 1 ? "unidad" : "unidades") : "sin unidad confirmada"}`;

function AmountCell({ row, quantity }: { row: PurchaseOrderRow; quantity: number }) {
  if (quantity <= 0) return <span className="text-[var(--muted)]">—</span>;
  if (row.price === null || row.priceStatus === "pending") return <Badge variant="warning">Precio pendiente</Badge>;
  return (
    <div className="space-y-0.5 text-right tabular-nums">
      <div className="font-semibold">{formatCurrency(lineAmount(row.price, quantity))}</div>
      {row.priceStatus === "provisional" && row.offerPrice ? (
        <div className="text-xs text-[var(--muted)]">A oferta: {formatCurrency(lineAmount(row.offerPrice, quantity))}</div>
      ) : null}
    </div>
  );
}

type OrderRowViewProps = {
  row: PurchaseOrderRow;
  quantity: number;
  invalid: boolean;
  disabled: boolean;
  onChange: (row: PurchaseOrderRow, text: string) => void;
  onRemove: (row: PurchaseOrderRow) => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void;
};

const OrderRowView = memo(function OrderRowView({ row, quantity, invalid, disabled, onChange, onRemove, onKeyDown }: OrderRowViewProps) {
  return (
    <TableRow className={row.unexpected ? "bg-[rgba(255,179,0,0.1)]" : undefined}>
      <TableCell className="whitespace-nowrap align-top font-mono text-xs">{row.code || "—"}</TableCell>
      <TableCell className="min-w-64 align-top">
        <div className="font-medium">{row.name}</div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--muted)]">
          <span>{row.block}</span>
          {row.notice && <Badge variant="warning">{row.notice}</Badge>}
        </div>
        {row.references.length > 0 && (
          <div className="mt-1 text-xs text-[var(--muted)]">
            {row.references.map(reference => `${reference.label}: ${formatCurrency(reference.value)}`).join(" · ")}
          </div>
        )}
        {row.unexpected && (
          <div className="mt-1 flex items-center gap-1 text-xs font-medium text-[#7a5200]">
            <AlertTriangle className="h-3.5 w-3.5" /> El archivo trae «{row.unexpected}» en la celda del pedido. Revisalo.
          </div>
        )}
      </TableCell>
      <TableCell className="whitespace-nowrap align-top text-xs">{row.unitsPerPack ? `${row.unitsPerPack} u. por bulto` : "—"}</TableCell>
      <TableCell className="whitespace-nowrap text-right align-top tabular-nums">
        {row.price !== null ? (
          <>
            <div className="font-semibold">{formatCurrency(row.price)}</div>
            {row.offerPrice ? <div className="text-xs text-[var(--muted)]">Oferta {formatCurrency(row.offerPrice)}</div> : null}
          </>
        ) : <span className="text-xs text-[var(--muted)]">Sin precio</span>}
        {row.pricingNote && <div className="max-w-48 whitespace-normal text-xs text-[var(--muted)]">{row.pricingNote}</div>}
      </TableCell>
      <TableCell className="align-top">
        <div className="flex items-center justify-end gap-1">
          <Input
            data-qty
            inputMode="numeric"
            autoComplete="off"
            aria-label={`Cantidad de ${row.name}`}
            aria-invalid={invalid}
            title={invalid ? "Ingresá un número entero mayor o igual a 0" : undefined}
            disabled={disabled}
            value={quantity > 0 ? String(quantity) : ""}
            placeholder="0"
            onChange={event => onChange(row, event.target.value)}
            onKeyDown={onKeyDown}
            className={`h-9 w-20 rounded-lg border bg-white px-2 py-0 text-right text-sm tabular-nums shadow-[var(--shadow-sm)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--ring)] ${invalid ? "border-[var(--danger)]" : "border-[var(--border-strong)]"}`}
          />
          <Button
            type="button" size="icon" variant="ghost" className="h-9 w-9"
            aria-label={`Quitar ${row.name} del pedido`}
            disabled={disabled || (quantity <= 0 && !row.unexpected)}
            onClick={() => onRemove(row)}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
        {invalid && <div className="mt-1 text-right text-xs text-[var(--danger)]">Solo números enteros</div>}
      </TableCell>
      <TableCell className="whitespace-nowrap align-top"><AmountCell row={row} quantity={quantity} /></TableCell>
    </TableRow>
  );
});

export function OrderEditor({ order }: { order: PurchaseOrder }) {
  const [quantities, setQuantities] = useState(() => new Map(order.rows.flatMap(row => (row.quantity ? [[row.id, row.quantity] as const] : []))));
  const [headerValues, setHeaderValues] = useState(() => Object.fromEntries(order.headerFields.map(field => [field.id, field.value])));
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [downloading, setDownloading] = useState(false);
  const [invalidRow, setInvalidRow] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [sheet, setSheet] = useState("all");
  const [block, setBlock] = useState("all");
  const [onlyOrdered, setOnlyOrdered] = useState(false);
  const [onlyReview, setOnlyReview] = useState(false);
  const [page, setPage] = useState(1);
  const [keepVisible, setKeepVisible] = useState<ReadonlySet<string>>(new Set());
  const deferredSearch = useDeferredValue(search);

  const pending = useRef(new Map<string, number>());
  const pendingHeader = useRef(new Map<string, string>());
  const chain = useRef<Promise<void>>(Promise.resolve());
  const timer = useRef<number | undefined>(undefined);
  const tableRef = useRef<HTMLDivElement>(null);
  const focusFirst = useRef(false);

  const rowById = useMemo(() => new Map(order.rows.map(row => [row.id, row])), [order.rows]);
  const searchIndex = useMemo(() => order.rows.map(row => normalizeSearchText(`${row.code} ${row.name}`)), [order.rows]);
  const reviewCount = useMemo(() => order.rows.filter(row => row.unexpected && !quantities.has(row.id)).length, [order.rows, quantities]);

  const summary = useMemo(() => {
    const ordered = [...quantities.keys()].flatMap(id => rowById.get(id) ?? []);
    return summarizeOrder(ordered, quantities);
  }, [quantities, rowById]);

  const blocks = useMemo(() => {
    const names = new Set<string>();
    for (const row of order.rows) if (sheet === "all" || String(row.sheet) === sheet) names.add(row.block);
    return [...names];
  }, [order.rows, sheet]);

  const filtered = useMemo(() => {
    const tokens = normalizeSearchText(deferredSearch).split(/\s+/).filter(Boolean);
    return order.rows.filter((row, index) => {
      if (sheet !== "all" && String(row.sheet) !== sheet) return false;
      if (block !== "all" && row.block !== block) return false;
      if (onlyOrdered && !(quantities.get(row.id) ?? 0) && !keepVisible.has(row.id)) return false;
      if (onlyReview && !(row.unexpected && !quantities.has(row.id))) return false;
      return tokens.every(token => searchIndex[index].includes(token));
    });
  }, [order.rows, searchIndex, deferredSearch, sheet, block, onlyOrdered, onlyReview, quantities, keepVisible]);

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    const run = async () => {
      while (pending.current.size || pendingHeader.current.size) {
        const items = [...pending.current].map(([rowId, quantity]) => ({ rowId, quantity }));
        const fields = [...pendingHeader.current].map(([id, value]) => ({ id, value }));
        pending.current.clear();
        pendingHeader.current.clear();
        try {
          for (let start = 0; start < items.length; start += BATCH_SIZE) {
            await savePurchaseOrderQuantities(order.id, items.slice(start, start + BATCH_SIZE));
          }
          if (fields.length) await savePurchaseOrderHeader(order.id, fields);
        } catch (error) {
          // Keep unsaved edits unless the employee already typed something newer.
          for (const item of items) if (!pending.current.has(item.rowId)) pending.current.set(item.rowId, item.quantity);
          for (const field of fields) if (!pendingHeader.current.has(field.id)) pendingHeader.current.set(field.id, field.value);
          setSaveState("error");
          throw error;
        }
      }
      setSaveState("saved");
    };
    chain.current = chain.current.catch(() => undefined).then(run);
    return chain.current;
  }, [order.id]);

  const scheduleSave = useCallback(() => {
    setSaveState("saving");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { flush().catch(() => undefined); }, SAVE_DELAY_MS);
  }, [flush]);

  useEffect(() => {
    const queued = pending.current;
    const queuedHeader = pendingHeader.current;
    const hasUnsaved = () => queued.size > 0 || queuedHeader.size > 0;
    const warn = (event: BeforeUnloadEvent) => {
      if (hasUnsaved()) event.preventDefault();
    };
    const save = () => {
      if (document.visibilityState === "hidden" && hasUnsaved()) flush().catch(() => undefined);
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("visibilitychange", save);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("visibilitychange", save);
      window.clearTimeout(timer.current);
      if (hasUnsaved()) flush().catch(() => undefined);
    };
  }, [flush]);

  useEffect(() => {
    if (!focusFirst.current) return;
    focusFirst.current = false;
    tableRef.current?.querySelector<HTMLInputElement>("input[data-qty]")?.focus();
  }, [currentPage]);

  const setQuantity = useCallback((row: PurchaseOrderRow, value: number) => {
    setQuantities(previous => {
      const next = new Map(previous);
      if (value > 0) next.set(row.id, value);
      else next.delete(row.id);
      return next;
    });
    setKeepVisible(previous => (previous.has(row.id) ? previous : new Set(previous).add(row.id)));
    pending.current.set(row.id, value);
    scheduleSave();
  }, [scheduleSave]);

  const handleChange = useCallback((row: PurchaseOrderRow, text: string) => {
    const parsed = parseQuantityInput(text);
    if (!parsed.ok) {
      setInvalidRow(row.id);
      return;
    }
    setInvalidRow(null);
    setQuantity(row, parsed.value ?? 0);
  }, [setQuantity]);

  const handleRemove = useCallback((row: PurchaseOrderRow) => {
    setInvalidRow(null);
    setQuantity(row, 0);
  }, [setQuantity]);

  const handleKeyDown = useCallback((event: React.KeyboardEvent<HTMLInputElement>) => {
    const step = event.key === "Enter" || event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const inputs = [...(tableRef.current?.querySelectorAll<HTMLInputElement>("input[data-qty]") ?? [])];
    const index = inputs.indexOf(event.currentTarget);
    const target = inputs[index + step];
    if (target) target.focus();
    else if (step === 1 && currentPage < pages) {
      focusFirst.current = true;
      setPage(currentPage + 1);
    }
  }, [currentPage, pages]);

  function changeFilter(update: () => void) {
    update();
    setPage(1);
  }

  async function handleDownload() {
    setDownloading(true);
    try {
      await flush();
      const blob = await downloadPurchaseOrder(order.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = order.fileName;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo descargar el archivo.");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="break-words text-lg font-semibold">{order.fileName}</h2>
              <p className="text-sm text-[var(--muted)]">
                {[order.list.label, order.list.validity].filter(Boolean).join(" · ") || order.template.label}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span aria-live="polite" className={`text-xs ${saveState === "error" ? "font-semibold text-[var(--danger)]" : "text-[var(--muted)]"}`}>
                {saveState === "saving" ? "Guardando..." : saveState === "error" ? "No se pudo guardar. Reintentá." : "Guardado"}
              </span>
              <Button variant="outline" asChild><Link href="/purchase-orders">Volver</Link></Button>
              <ExcelExport
                options={{
                  fileName: "pedido-filtrado",
                  disabled: invalidRow !== null,
                  sheets: () => [
                    excelTable("Artículos filtrados", filtered, [
                      ["Hoja", (row) => row.sheetName],
                      ["Bloque", (row) => row.block],
                      ["Código", (row) => row.code],
                      ["Producto", (row) => row.name],
                      ["Precio", (row) => row.price],
                      [
                        "Estado del precio",
                        (row) =>
                          row.priceStatus === "known"
                            ? "Confirmado"
                            : row.priceStatus === "provisional"
                              ? "Provisional"
                              : "Pendiente",
                      ],
                      ["Cantidad", (row) => quantities.get(row.id) ?? null],
                      [
                        "Unidad",
                        (row) => (row.unit === "units" ? "Unidades" : "Sin confirmar"),
                      ],
                    ]),
                  ],
                }}
              />
              <Button onClick={handleDownload} disabled={downloading}>
                <Download className="h-4 w-4" /> {downloading ? "Preparando..." : "Descargar plantilla completa"}
              </Button>
            </div>
          </div>
          <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div><dt className="text-[var(--muted)]">Renglones pedidos</dt><dd className="text-lg font-semibold tabular-nums">{summary.lines}</dd></div>
            <div>
              <dt className="text-[var(--muted)]">Cantidades</dt>
              <dd className="font-semibold tabular-nums">
                {summary.units > 0 && <div>{quantityLabel(summary.units, "units")}</div>}
                {summary.unconfirmedQuantity > 0 && <div>{quantityLabel(summary.unconfirmedQuantity, "unconfirmed")}</div>}
                {summary.units === 0 && summary.unconfirmedQuantity === 0 && "—"}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--muted)]">{summary.isPartial ? "Importe conocido (parcial)" : "Total valorizado"}</dt>
              <dd className="text-lg font-semibold tabular-nums">{formatCurrency(summary.total)}</dd>
            </div>
            <div>
              <dt className="text-[var(--muted)]">Por valorizar</dt>
              <dd className="font-semibold tabular-nums">{summary.pendingLines} sin precio{summary.provisionalLines > 0 ? ` · ${summary.provisionalLines} con precio provisorio` : ""}</dd>
            </div>
          </dl>
          {summary.isPartial && (
            <p role="status" className="rounded-xl bg-[rgba(255,179,0,0.14)] p-3 text-sm text-[#7a5200]">
              El total no es definitivo: {summary.pendingLines > 0 ? `${summary.pendingLines} artículos seleccionados no tienen precio` : ""}
              {summary.pendingLines > 0 && summary.provisionalLines > 0 ? " y " : ""}
              {summary.provisionalLines > 0 ? `${summary.provisionalLines} están valorizados a precio común mientras se define la oferta` : ""}.
            </p>
          )}
        </CardContent>
      </Card>

      {order.headerFields.length > 0 && (
        <Card>
          <CardContent className="space-y-3 p-4">
            <div>
              <h3 className="font-semibold">Encabezado del proveedor</h3>
              <p className="text-sm text-[var(--muted)]">El proveedor pide completar estos datos. Se escriben en su lugar original del archivo.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {order.headerFields.map(field => (
                <label key={field.id} className="space-y-1 text-sm">
                  <span className="text-[var(--muted)]">{field.label}</span>
                  <Input
                    value={headerValues[field.id] ?? ""}
                    maxLength={field.maxLength}
                    disabled={downloading}
                    onChange={event => {
                      setHeaderValues(previous => ({ ...previous, [field.id]: event.target.value }));
                      pendingHeader.current.set(field.id, event.target.value);
                      scheduleSave();
                    }}
                  />
                </label>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="space-y-4 p-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="relative min-w-60 flex-1">
              <Search className="absolute left-3 top-3.5 h-4 w-4 text-[var(--muted)]" />
              <Input
                className="pl-9"
                placeholder="Buscar por código o descripción"
                aria-label="Buscar por código o descripción"
                value={search}
                onChange={event => changeFilter(() => setSearch(event.target.value))}
              />
            </div>
            {order.sheets.length > 1 && (
              <Select className="w-auto max-w-56" aria-label="Filtrar por hoja" value={sheet} onChange={event => changeFilter(() => { setSheet(event.target.value); setBlock("all"); })}>
                <option value="all">Todas las hojas</option>
                {order.sheets.map(item => <option key={item.index} value={item.index}>{item.name}</option>)}
              </Select>
            )}
            {blocks.length > 1 && (
              <Select className="w-auto max-w-64" aria-label="Filtrar por rubro" value={block} onChange={event => changeFilter(() => setBlock(event.target.value))}>
                <option value="all">Todos los rubros</option>
                {blocks.map(name => <option key={name} value={name}>{name}</option>)}
              </Select>
            )}
            <label className="flex h-12 items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={onlyOrdered}
                onChange={event => changeFilter(() => { setOnlyOrdered(event.target.checked); setKeepVisible(new Set()); })}
              />
              Solo pedidos
            </label>
            {reviewCount > 0 && (
              <Button variant={onlyReview ? "warning" : "outline"} onClick={() => changeFilter(() => setOnlyReview(value => !value))}>
                <AlertTriangle className="h-4 w-4" /> Revisar ({reviewCount})
              </Button>
            )}
          </div>

          <div ref={tableRef} className="overflow-x-auto rounded-xl border border-[var(--border)]">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Código</TableHead>
                  <TableHead>Producto</TableHead>
                  <TableHead>Presentación</TableHead>
                  <TableHead className="text-right">Precio</TableHead>
                  <TableHead className="text-right">Cantidad</TableHead>
                  <TableHead className="text-right">Subtotal</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map(row => (
                  <OrderRowView
                    key={row.id}
                    row={row}
                    quantity={quantities.get(row.id) ?? 0}
                    invalid={invalidRow === row.id}
                    disabled={downloading}
                    onChange={handleChange}
                    onRemove={handleRemove}
                    onKeyDown={handleKeyDown}
                  />
                ))}
              </TableBody>
            </Table>
            {visible.length === 0 && <p className="py-8 text-center text-sm text-[var(--muted)]">No hay artículos para mostrar con estos filtros.</p>}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <span className="text-[var(--muted)]">{filtered.length.toLocaleString("es-AR")} de {order.rows.length.toLocaleString("es-AR")} artículos</span>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)} aria-label="Página anterior"><ChevronLeft className="h-4 w-4" /></Button>
              <span className="tabular-nums">Página {currentPage} de {pages}</span>
              <Button size="sm" variant="outline" disabled={currentPage >= pages} onClick={() => setPage(currentPage + 1)} aria-label="Página siguiente"><ChevronRight className="h-4 w-4" /></Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
