"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowUpRight, ChevronDown, Download, Eye, Printer, X } from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";

import { CashMetricInfo } from "@/components/cash-register/cash-metric-info";
import { Button } from "@/components/ui/button";
import { Modal, ModalPanel } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import type { CashRegisterClosureDetail } from "@/lib/api/types";
import { getHistoricalShift } from "@/lib/api/cash-register";
import {
  CASH_REGISTER_PAYMENT_LABELS,
  cashRegisterMovements,
  cashRegisterSaleReference,
  formatCashRegisterDate,
} from "@/lib/cash-register-detail";
import { useCashRegisterClosureDetail } from "@/lib/hooks/use-cash-register";
import {
  buildCashRegisterClosureReceiptHtml,
  cashRegisterPaymentNote,
  cashRegisterTicketCode,
  cashRegisterTicketPayments,
  downloadCashRegisterClosureReceiptPdf,
} from "@/lib/printing/cash-register-closure-receipt";
import {
  buildCashRegisterClosureReportHtml,
  downloadCashRegisterClosureReportPdf,
} from "@/lib/printing/cash-register-closure-report";
import { THERMAL_PAPER_WIDTH_MM } from "@/lib/printing/thermal-paper";
import { cn, formatCurrency } from "@/lib/utils";

const closureViews = [
  { id: "summary", label: "Resumen" },
  { id: "sales", label: "Ventas" },
  { id: "movements", label: "Egresos y cobros" },
  { id: "documents", label: "Comprobantes" },
] as const;

type ClosureView = (typeof closureViews)[number]["id"];
type DocumentType = "summary" | "report";

const openingExplanation = "Efectivo registrado al abrir este turno de caja.";

function currency(value: number | null) {
  return value == null ? "Sin dato" : formatCurrency(value);
}

function SaleList({ closure }: { closure: CashRegisterClosureDetail }) {
  return (
    <section aria-label="Ventas del turno" className="space-y-3">
      <header className="flex flex-wrap items-baseline justify-between gap-2 px-1">
        <h3 className="font-semibold">Ventas del turno</h3>
        <p className="text-sm text-[var(--muted)]">{closure.salesCount} {closure.salesCount === 1 ? "venta" : "ventas"}</p>
      </header>
      {closure.sales.length ? closure.sales.map(sale => (
        <details key={sale.id} className="group/sale overflow-hidden rounded-2xl border border-[var(--border)] bg-white">
          <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 px-3 py-3 hover:bg-[var(--background)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--primary)] sm:gap-4 sm:px-4 [&::-webkit-details-marker]:hidden">
            <div className="min-w-0">
              <p className="font-semibold">Venta {cashRegisterSaleReference(sale.id, sale.ticketNumber)}</p>
              <p className="text-xs text-[var(--muted)]">{formatCashRegisterDate(sale.createdAt)}{sale.customerName && ` · ${sale.customerName}`}</p>
            </div>
            <span className="text-right text-sm font-semibold tabular-nums">{formatCurrency(sale.total)}</span>
            <ChevronDown aria-hidden="true" className="h-4 w-4 text-[var(--muted)] transition-transform group-open/sale:rotate-180" />
          </summary>
          {sale.items?.length ? (
            <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
              {sale.items.map(item => (
                <li key={item.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 px-3 py-2.5 text-sm sm:px-4">
                  <div>
                    <p>{item.name}</p>
                    <p className="text-xs tabular-nums text-[var(--muted)]">{item.quantity} × {formatCurrency(item.price)}</p>
                  </div>
                  <span className="text-right font-medium tabular-nums">{formatCurrency(item.total)}</span>
                </li>
              ))}
            </ul>
          ) : <p className="border-t px-3 py-3 text-sm text-[var(--muted)] sm:px-4">Sin productos disponibles para esta venta.</p>}
          {sale.discountAmount > 0 && (
            <p className="flex flex-wrap justify-between gap-2 border-t bg-[var(--background)] px-3 py-2.5 text-sm sm:px-4">
              <span>Descuento aplicado</span><span className="font-medium tabular-nums">−{formatCurrency(sale.discountAmount)}</span>
            </p>
          )}
          <p className="border-t px-3 py-2 text-xs text-[var(--muted)] sm:px-4">
            ID de venta <span className="select-all break-all font-mono">{sale.id}</span>
          </p>
        </details>
      )) : <p className="rounded-2xl border border-dashed border-[var(--border)] p-4 text-sm text-[var(--muted)]">Sin ventas disponibles para este turno.</p>}
    </section>
  );
}

function MovementList({ section }: { section: ReturnType<typeof cashRegisterMovements>[number] }) {
  return (
    <section aria-label={section.title} className="overflow-hidden rounded-2xl border border-[var(--border)] bg-white">
      <header className="flex flex-wrap justify-between gap-2 bg-[var(--background)] px-4 py-3">
        <div>
          <h3 className="font-semibold">{section.title}</h3>
          <p className="text-xs text-[var(--muted)]">{section.rows.length} {section.rows.length === 1 ? "movimiento" : "movimientos"}</p>
        </div>
        <p className="font-semibold tabular-nums">{formatCurrency(section.total)}</p>
      </header>
      {section.rows.length ? (
        <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
          {section.rows.map(row => (
            <li key={row.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 px-4 py-3 text-sm">
              <div className="min-w-0">
                <p className="font-semibold">{row.title}</p>
                {row.detail && <p className="whitespace-pre-wrap text-[var(--muted)]">{row.detail}</p>}
                <p className="mt-1 text-xs text-[var(--muted)]">{formatCashRegisterDate(row.date)}</p>
              </div>
              <div className="text-right">
                <p className="font-semibold tabular-nums">{formatCurrency(row.amount)}</p>
                <p className="text-xs text-[var(--muted)]">{row.payment}</p>
              </div>
            </li>
          ))}
        </ul>
      ) : <p className="border-t px-4 py-3 text-sm text-[var(--muted)]">Sin movimientos registrados.</p>}
    </section>
  );
}

function PaymentBreakdown({ expense = false, rows, note }: {
  expense?: boolean;
  rows: ReturnType<typeof cashRegisterTicketPayments>;
  note?: string | null;
}) {
  const Icon = expense ? ArrowUpRight : ArrowDownLeft;
  const title = expense ? "Egresos" : "Ingresos";
  const accent = expense ? "bg-[#fff0ea] text-[#943d25]" : "bg-[#e6f4ed] text-[#245d47]";
  return (
    <section className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-white">
      <header className="flex items-center gap-2 p-3 sm:p-4">
        <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-lg", accent)}>
          <Icon aria-hidden="true" className="h-4 w-4" />
        </span>
        <h3 className="font-semibold">{title} por medio de pago</h3>
      </header>
      {rows.length ? (
        <dl className="flex flex-1 flex-col">
          {rows.map(row => (
            <div key={row.code} className="mx-3 grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-b border-[var(--border)] py-2 text-sm sm:mx-4">
              <dt className="text-[var(--muted)]">{row.label}</dt>
              <dd className="text-right font-medium tabular-nums">{formatCurrency(row.amount)}</dd>
            </div>
          ))}
          <div className={cn("mt-auto flex flex-wrap justify-between gap-2 px-3 py-2.5 text-sm font-semibold sm:px-4", accent)}>
            <dt className="flex items-center gap-1">
              <span>Total de {title.toLowerCase()}</span>
              <CashMetricInfo
                label={`Total de ${title.toLowerCase()}`}
                explanation={expense
                  ? "Suma de los egresos registrados durante el turno por todos los medios de pago."
                  : "Suma de los cobros del turno por todos los medios de pago, incluidos los cobros de cuenta. El efectivo inicial se muestra por separado."}
              />
            </dt>
            <dd className="self-center tabular-nums">{formatCurrency(rows.reduce((sum, row) => sum + row.amount, 0))}</dd>
          </div>
        </dl>
      ) : <p className="px-4 pb-4 text-sm text-[var(--muted)]">Sin cobros asociados al turno.</p>}
      {note && <p className="px-4 py-2 text-xs text-[var(--muted)]">{note}</p>}
    </section>
  );
}

export function ClosureDetailModal({ id, onClose }: { id: string; onClose: () => void }) {
  const isHistorical = id.startsWith("turno-");
  const detailQuery = useCashRegisterClosureDetail(isHistorical ? null : id);
  const historicalQuery = useQuery({
    queryKey: ["cash-register", "historical-shift", id],
    queryFn: ({ signal }) => getHistoricalShift(id, signal),
    enabled: isHistorical,
  });
  const query = isHistorical ? historicalQuery : detailQuery;
  const closure = detailQuery.data;
  const historical = historicalQuery.data;
  const shift = query.data;

  const [view, setView] = useState<ClosureView>("summary");
  const [documentType, setDocumentType] = useState<DocumentType>("summary");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [loadedPreview, setLoadedPreview] = useState<string | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const panelId = useId();
  const previewId = `${panelId}-preview`;
  const isReport = documentType === "report" && Boolean(closure);
  const preview = useMemo(() => {
    if (view !== "documents" || !shift) return null;
    return documentType === "report" && closure
      ? buildCashRegisterClosureReportHtml(closure)
      : buildCashRegisterClosureReceiptHtml(shift);
  }, [closure, documentType, shift, view]);

  const title = historical && !historical.closedAt ? "Detalle de turno" : "Detalle de cierre";
  const difference = closure?.difference;
  const movements = closure && view === "movements" ? cashRegisterMovements(closure) : [];

  function downloadDocument() {
    if (isReport && closure) downloadCashRegisterClosureReportPdf(closure);
    else if (shift) downloadCashRegisterClosureReceiptPdf(shift);
  }

  function printDocument() {
    const frame = frameRef.current?.contentWindow;
    try {
      if (frame && loadedPreview === preview) {
        frame.focus();
        frame.print();
        return;
      }
    } catch {
      // Offer the PDF when the browser does not allow iframe printing.
    }
    downloadDocument();
  }

  return (
    <Modal label={title} onClose={onClose}>
      <ModalPanel className="flex h-full max-w-5xl flex-col overflow-hidden sm:h-[min(100%,48rem)]">
        <div className="shrink-0 border-b border-[var(--border)] bg-white">
          <header className="flex items-start justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4">
            <div className="min-w-0">
              <h2 className="text-xl font-semibold leading-tight sm:text-2xl">{title}</h2>
              {shift && <p className="mt-1 text-sm text-[var(--muted)]">{historical ? "Histórico DSI · Turno" : "Sesión"} #{cashRegisterTicketCode(shift)}</p>}
            </div>
            <Button variant="ghost" size="icon" className="shrink-0" aria-label="Cerrar detalle" onClick={onClose}>
              <X aria-hidden="true" className="h-5 w-5" />
            </Button>
          </header>
          {shift && !query.isError && (
            <div role="group" aria-label="Secciones del detalle" className="grid grid-cols-2 gap-1 px-3 pb-3 sm:grid-cols-none sm:auto-cols-fr sm:grid-flow-col sm:px-6">
              {closureViews.filter(option => !isHistorical || option.id === "summary" || option.id === "documents").map(option => (
                <Button
                  key={option.id}
                  size="sm"
                  variant="ghost"
                  aria-controls={panelId}
                  aria-pressed={view === option.id}
                  className="h-10 px-1 text-[var(--muted)] aria-pressed:bg-[#e6f4ed] aria-pressed:text-[#245d47] sm:px-3 sm:text-sm"
                  onClick={() => {
                    if (option.id === view) return;
                    setView(option.id);
                    setLoadedPreview(null);
                    contentRef.current?.scrollTo({ top: 0 });
                  }}
                >{option.label}</Button>
              ))}
            </div>
          )}
        </div>

        <div id={panelId} ref={contentRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[var(--background)] p-3 sm:p-6">
          {query.isPending ? (
            <div role="status" aria-label="Cargando detalle de caja" className="space-y-3">
              <Skeleton className="h-32" />
              <Skeleton className="h-52" />
            </div>
          ) : query.isError ? (
            <div role="alert" className="flex flex-wrap items-center gap-3">
              <p>No se pudo cargar el detalle de caja.</p>
              <Button variant="outline" size="sm" onClick={() => void query.refetch()}>Reintentar</Button>
            </div>
          ) : shift && (
            <>
              {view === "summary" && (
                <div className="space-y-3 sm:space-y-4">
                  <section aria-label="Resumen del turno" className="rounded-2xl bg-[#25483b] p-4 text-white sm:p-5">
                    <dl className="grid grid-cols-2 gap-x-3 gap-y-4 text-sm sm:grid-cols-4 sm:items-center">
                      <div className="col-span-2">
                        <dt className="flex items-center gap-1 font-semibold">
                          <span>{shift.closedAt ? "Importe registrado al cierre" : "Efectivo inicial"}</span>
                          <CashMetricInfo
                            label={shift.closedAt ? "Importe registrado al cierre" : "Efectivo inicial"}
                            explanation={shift.closedAt
                              ? "Efectivo guardado al cerrar el turno. Si se ingresó un conteo, se usa ese importe. Si se cerró sin cargarlo, Milan guarda el efectivo esperado."
                              : openingExplanation}
                          />
                        </dt>
                        <dd className="mt-1 text-3xl font-bold tabular-nums sm:text-4xl">{currency(shift.closedAt ? shift.actualCash : shift.openingCash)}</dd>
                        {difference != null && (
                          <dd className="mt-2 flex items-center gap-1">
                            <span className={cn("rounded-lg px-2 py-1 text-xs font-semibold",
                              difference === 0 ? "bg-[#e6f4ed] text-[#245d47]" : "bg-[#fff0ea] text-[#943d25]")}>
                              {difference === 0 ? "Sin diferencia" : `Diferencia ${formatCurrency(difference)}`}
                            </span>
                            <CashMetricInfo
                              label="Diferencia de caja"
                              explanation={difference === 0
                                ? "El efectivo registrado al cierre coincide con el esperado. Si se cerró sin cargar un conteo, Milan guarda el esperado y la diferencia queda en cero."
                                : "Efectivo registrado al cierre menos efectivo esperado. Un resultado negativo indica un faltante y uno positivo, un sobrante."}
                            />
                          </dd>
                        )}
                      </div>
                      {shift.closedAt && <div>
                        <dt className="flex items-center gap-1 text-[#e0eee8]">
                          <span>Efectivo inicial</span>
                          <CashMetricInfo label="Efectivo inicial" explanation={openingExplanation} />
                        </dt>
                        <dd className="text-lg font-semibold tabular-nums">{formatCurrency(shift.openingCash)}</dd>
                      </div>}
                      {closure && <div>
                        <dt className="flex items-center gap-1 text-[#e0eee8]">
                          <span>Total vendido</span>
                          <CashMetricInfo label="Total vendido" explanation="Suma de las ventas del turno después de descuentos. Incluye ventas a cuenta, aunque una parte siga pendiente de cobro." />
                        </dt>
                        <dd className="text-lg font-semibold tabular-nums">{formatCurrency(closure.salesTotal)}</dd>
                        <dd className="flex items-center gap-1 text-xs text-[#e0eee8]">
                          <span>{closure.salesCount} {closure.salesCount === 1 ? "venta" : "ventas"}</span>
                          <CashMetricInfo label="Cantidad de ventas" explanation="Cantidad de ventas registradas en este turno. Cada venta se cuenta una vez, aunque tenga varios pagos." />
                        </dd>
                      </div>}
                    </dl>
                  </section>

                  <div className={cn("grid gap-3", closure && "md:grid-cols-2")}>
                    <PaymentBreakdown rows={cashRegisterTicketPayments(shift)} note={cashRegisterPaymentNote(shift)} />
                    {closure && <PaymentBreakdown expense rows={Object.entries(CASH_REGISTER_PAYMENT_LABELS).map(([code, label]) => ({
                      code, label, amount: closure.supplierPaymentTotals[code as keyof typeof CASH_REGISTER_PAYMENT_LABELS] ?? 0,
                    }))} />}
                  </div>

                  <section className="rounded-2xl border border-[var(--border)] bg-white p-4">
                    <h3 className="mb-3 font-semibold">Datos del turno</h3>
                    <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3 [&_dd]:font-medium [&_dt]:text-[var(--muted)]">
                      <div><dt>Apertura</dt><dd>{formatCashRegisterDate(shift.openedAt)}</dd></div>
                      <div><dt>Cierre</dt><dd>{shift.closedAt ? formatCashRegisterDate(shift.closedAt) : "Sin cierre registrado"}</dd></div>
                      {historical ? (
                        <div><dt>Operador</dt><dd>{historical.operator || "Sin dato"}</dd></div>
                      ) : closure && (
                        <>
                          <div>
                            <dt className="flex items-center gap-1">
                              <span>Efectivo esperado</span>
                              <CashMetricInfo label="Efectivo esperado" explanation="Saldo en efectivo calculado por Milan a partir de la apertura y de los cobros y egresos en efectivo del turno." />
                            </dt>
                            <dd className="tabular-nums">{currency(closure.expectedCash)}</dd>
                          </div>
                          <div><dt>Abierta por</dt><dd>{closure.openedBy?.name ?? "Sin dato"}</dd></div>
                          <div><dt>Cerrada por</dt><dd>{closure.closedBy?.name ?? "Sin dato"}</dd></div>
                        </>
                      )}
                    </dl>
                  </section>
                </div>
              )}

              {view === "sales" && closure && <SaleList closure={closure} />}
              {view === "movements" && (
                <div className="space-y-3">{movements.map(section => <MovementList key={section.title} section={section} />)}</div>
              )}

              {view === "documents" && (
                <section aria-label="Comprobantes de caja" className="space-y-4">
                  <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-[var(--border)] bg-white p-3 sm:p-4">
                    {closure ? (
                      <label className="w-full max-w-xs space-y-1 text-sm font-medium">
                        <span>Formato del comprobante</span>
                        <Select value={documentType} onChange={event => setDocumentType(event.target.value as DocumentType)}>
                          <option value="summary">Ticket resumen · {THERMAL_PAPER_WIDTH_MM} mm</option>
                          <option value="report">Informe detallado · A4</option>
                        </Select>
                      </label>
                    ) : <p className="font-semibold">Ticket resumen · {THERMAL_PAPER_WIDTH_MM} mm</p>}
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" onClick={printDocument}><Printer aria-hidden="true" className="h-4 w-4" /> Imprimir</Button>
                      <Button size="sm" variant="success" onClick={downloadDocument}><Download aria-hidden="true" className="h-4 w-4" /> Descargar PDF</Button>
                      <Button size="sm" variant="ghost" aria-expanded={previewOpen} aria-controls={previewId} onClick={() => setPreviewOpen(!previewOpen)}>
                        <Eye aria-hidden="true" className="h-4 w-4" /> {previewOpen ? "Ocultar vista previa" : "Vista previa"}
                      </Button>
                    </div>
                  </div>
                  <div
                    id={previewId}
                    aria-hidden={!previewOpen}
                    className={previewOpen ? "overflow-hidden rounded-xl border border-[var(--border)] bg-white" : "pointer-events-none fixed h-0 w-0 overflow-hidden"}
                  >
                    {preview && <iframe
                      ref={frameRef}
                      title={isReport ? "Vista previa del informe A4" : "Vista previa del ticket resumen"}
                      srcDoc={preview}
                      onLoad={() => setLoadedPreview(preview)}
                      tabIndex={previewOpen ? 0 : -1}
                      className={previewOpen ? "mx-auto block h-[min(55dvh,36rem)] w-full max-w-[210mm] border-0" : "block h-[297mm] w-[210mm] border-0"}
                    />}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </ModalPanel>
    </Modal>
  );
}
