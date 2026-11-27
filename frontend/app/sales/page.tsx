"use client";
import { ExcelExport } from "@/components/ui/excel-export";
import { saleDetailSheets } from "@/lib/excel-sheets";


import { useQuery } from "@tanstack/react-query";
import {
  CalendarDays,
  ChartNoAxesCombined,
  ChevronLeft,
  ChevronRight,
  Eye,
  ReceiptText,
  Trash2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { HistoricalSaleDetail } from "@/components/historical-sale-detail";
import { getSalesHistory, type SalesHistoryRow } from "@/lib/api/sales-history";
import { AppShell } from "@/components/layout/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal, ModalPanel } from "@/components/ui/modal";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  useDeleteSale,
  useIssueSaleFiscalTicket,
  useRetrySaleBilling,
  useSaleDetail,
} from "@/lib/hooks/use-sales";
import { useSettings } from "@/lib/hooks/use-settings";
import { getSalesInsightsByRange } from "@/lib/api/analytics";
import { buildArcaQrUrl } from "@/lib/printing/arca-qr";
import { prepareDeliveryNotePrintWindow, printDeliveryNote } from "@/lib/printing/delivery-note";
import {
  buildSaleReceiptHtml,
  downloadSaleReceiptPdf,
  tryPrintSaleReceipt,
} from "@/lib/printing/sale-receipt";
import { formatCurrency } from "@/lib/utils";

const PAYMENT_LABELS = {
  cash: "Efectivo",
  transfer: "Transferencia",
  credit_card: "Tarjeta de crédito",
  debit_card: "Tarjeta de débito",
  mixed: "Mixto",
} as const;

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
}

function toDateInputValue(date: Date) {
  const zoned = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit", day: "2-digit",
  });
  return zoned.format(date);
}

const BILLING_BADGES = {
  billed: {
    label: "Facturado",
    variant: "success" as const,
    tooltip: "La operación cuenta con un comprobante fiscal autorizado por ARCA.",
  },
  pending: {
    label: "Pendiente",
    variant: "warning" as const,
    tooltip: "La facturación todavía no fue autorizada. Podés reintentar la emisión.",
  },
  not_applicable: {
    label: "No fiscal",
    variant: "outline" as const,
    tooltip: "La venta fue registrada como consumidor final y todavía no tiene comprobante fiscal.",
  },
};

const SALES_PAGE_SIZE = 12;
const ALL_TIME_SALES_FROM = "1970-01-01";

function formatSaleDate(value: string) {
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    day: "2-digit",
    month: "short",
    year: "2-digit",
  }).format(new Date(value));
}

function formatSaleTime(value: string) {
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function paymentLabel(sale: SalesHistoryRow) {
  return sale.historical?.paymentLabel ?? (sale.paymentMethod ? PAYMENT_LABELS[sale.paymentMethod] : "Sin cobro vinculado");
}

function saleBadge(sale: SalesHistoryRow) {
  if (sale.status === "cancelled") return { label: "Anulado", variant: "outline" as const };
  if (sale.historical) return { label: sale.historical.document, variant: sale.historical.cae ? "success" as const : "outline" as const };
  return BILLING_BADGES[sale.billingStatus];
}

export default function SalesPage() {
  const { data: settings } = useSettings();
  const retryBilling = useRetrySaleBilling();
  const issueFiscalTicket = useIssueSaleFiscalTicket();
  const deleteSale = useDeleteSale();
  const [selectedSaleId, setSelectedSaleId] = useState<string | null>(null);
  const [fromDate, setFromDate] = useState(() => toDateInputValue(new Date()));
  const [toDate, setToDate] = useState(() => toDateInputValue(new Date()));
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [saleToDeleteId, setSaleToDeleteId] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [salePreviewHtml, setSalePreviewHtml] = useState<string | null>(null);
  const salePreviewIframeRef = useRef<HTMLIFrameElement | null>(null);
  const isHistorical = selectedSaleId?.startsWith("historico-") ?? false;
  const saleDetail = useSaleDetail(isHistorical ? null : selectedSaleId);
  const isSaleDetailLoading = saleDetail.isLoading || (saleDetail.isFetching && !saleDetail.data);
  const salesCountFrom = range?.from ?? ALL_TIME_SALES_FROM;
  const salesCountTo = range?.to ?? toDateInputValue(new Date());
  const history = useQuery({
    queryKey: ["sales", "history", salesCountFrom, salesCountTo, currentPage],
    queryFn: ({ signal }) => getSalesHistory(salesCountFrom, salesCountTo, currentPage, signal),
  });
  const salesInsights = useQuery({
    queryKey: ["sales", "insights", salesCountFrom, salesCountTo],
    queryFn: () => getSalesInsightsByRange(salesCountFrom, salesCountTo),
    enabled: range !== null,
  });
  const { isLoading, isError } = history;
  const paginatedSales = history.data?.items ?? [];
  const historyTotal = history.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(historyTotal / SALES_PAGE_SIZE));
  const safeCurrentPage = Math.min(currentPage, totalPages);

  if (history.data && currentPage > totalPages) setCurrentPage(totalPages);

  useEffect(() => {
    if (!saleDetail.data || saleDetail.data.fiscalInvoice?.pdfUrl) {
      return;
    }

    let cancelled = false;

    buildSaleReceiptHtml(saleDetail.data)
      .then((html) => {
        if (!cancelled) {
          setSalePreviewHtml(html);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSalePreviewHtml(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [saleDetail.data]);

  const handleRetryBilling = async (saleId: string) => {
    try {
      const sale = await retryBilling.mutateAsync(saleId);

      if (sale.billingStatus === "billed") {
        toast.success("La venta se facturó correctamente.");
        return;
      }

      toast.warning(sale.billingError ?? "La venta sigue pendiente de facturación.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo reintentar la facturación.";
      toast.error(message);
    }
  };

  const handleDeleteSale = async () => {
    if (!saleToDeleteId) {
      return;
    }

    try {
      await deleteSale.mutateAsync(saleToDeleteId);
      if (selectedSaleId === saleToDeleteId) {
        closeSaleDetail();
      }
      setSaleToDeleteId(null);
      toast.success("Venta eliminada.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo eliminar la venta.";
      toast.error(message);
    }
  };

  const handleIssueFiscalTicket = async (saleId: string) => {
    try {
      const sale = await issueFiscalTicket.mutateAsync(saleId);

      if (sale.billingStatus === "billed") {
        toast.success("La venta se facturó y pasó a ticket fiscal.");
        return;
      }

      toast.warning(sale.billingError ?? "La venta cambió a fiscal, pero la autorización quedó pendiente.");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "No se pudo facturar la venta como ticket fiscal.";
      toast.error(message);
    }
  };

  const handleApplyFilter = () => {
    if (!fromDate || !toDate) {
      toast.error("Completá ambas fechas.");
      return;
    }

    if (fromDate > toDate) {
      toast.error("La fecha desde no puede ser mayor a la fecha hasta.");
      return;
    }

    setRange({ from: fromDate, to: toDate });
    setCurrentPage(1);
  };

  const handleClearFilter = () => {
    setRange(null);
    setCurrentPage(1);
  };

  const closeSaleDetail = () => {
    setSelectedSaleId(null);
    setSalePreviewHtml(null);
  };

  const salePreviewUrl = saleDetail.data?.fiscalInvoice?.pdfUrl || null;
  const arcaInvoiceUrl = saleDetail.data
    ? buildArcaQrUrl({
        businessCuil: settings?.business.arcaCuil ?? null,
        createdAt: saleDetail.data.createdAt,
        fiscalInvoice: saleDetail.data.fiscalInvoice,
      })
    : null;

  return (
    <AppShell
      excelExport={{
        fileName: "ventas",
        disabled: isLoading || isError,
        url:
          "/exports/sales?" +
          new URLSearchParams({ from: salesCountFrom, to: salesCountTo }),
      }}
      title="Historial de ventas"
      subtitle="Operaciones, comprobantes y facturación en un solo lugar"
      headerVariant="sales"
      headerBadge={
        range
          ? salesInsights.isLoading
            ? "Calculando ventas…"
            : salesInsights.data && `${salesInsights.data.salesCount} ventas`
          : history.data && `${historyTotal} comprobantes`
      }
      headerBadgeTooltip={
        range
          ? `Ventas vigentes entre ${salesCountFrom} y ${salesCountTo}.`
          : "Cantidad total de comprobantes en el historial."
      }
    >
      <div className="space-y-4">
        <Card className="border-[#f4dfd3] bg-[linear-gradient(145deg,#ffffff,#fff7f2)]">
          <CardHeader className="pb-3">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#ffe5d6] text-[#b85d30]">
                <CalendarDays className="h-5 w-5" />
              </span>
              <div>
                <CardTitle>Consultar período</CardTitle>
                <p className="mt-1 text-xs text-[var(--muted)]">Analizá cantidad, facturación y productos destacados.</p>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-2">
                <label htmlFor="sales-from" className="text-sm font-medium text-[var(--foreground)]">Desde</label>
                <Input id="sales-from" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
              </div>
              <div className="space-y-2">
                <label htmlFor="sales-to" className="text-sm font-medium text-[var(--foreground)]">Hasta</label>
                <Input id="sales-to" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
              </div>
              <div className="flex items-end">
                <Button variant="outline" onClick={handleApplyFilter}>Filtrar</Button>
              </div>
              <div className="flex items-end">
                <Button variant="outline" onClick={handleClearFilter}>Limpiar filtros</Button>
              </div>
            </div>

            {range && salesInsights.data ? (
              <div className="grid gap-3 md:grid-cols-3">
                <div className="rounded-2xl border border-[var(--whole-wheat)] bg-[var(--eucalyptus-soft)] p-4">
                  <p className="text-xs text-[var(--muted)]">Cantidad de ventas</p>
                  <p className="text-lg font-semibold">{salesInsights.data.salesCount}</p>
                </div>
                <div className="rounded-2xl border border-[#dceade] bg-[#f2faf6] p-4">
                  <p className="text-xs text-[var(--muted)]">Total neto vendido</p>
                  <p className="text-lg font-semibold">{formatCurrency(salesInsights.data.totalSales)}</p>
                </div>
                <div className="rounded-2xl border border-[var(--whole-wheat)] bg-[var(--peach-soft)] p-4">
                  <p className="text-xs text-[var(--muted)]">Producto más vendido</p>
                  <p className="text-sm font-semibold">
                    {salesInsights.data.topProduct
                      ? `${salesInsights.data.topProduct.name} (${salesInsights.data.topProduct.quantitySold})`
                      : "Sin ventas en el período"}
                  </p>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card className="border-[#f4dfd3] bg-white/95">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#ffe5d6] text-[#b85d30]">
                  <ReceiptText className="h-5 w-5" />
                </span>
                <div>
                  <CardTitle>Ventas registradas</CardTitle>
                  <p className="mt-1 text-xs text-[var(--muted)]">Comprobantes, pagos y estado fiscal de cada operación.</p>
                </div>
              </div>
              <Badge
                variant="outline"
                tooltip="Cantidad de operaciones que se muestran en la página actual de la tabla. Usá los controles inferiores para navegar."
              ><ChartNoAxesCombined className="mr-1 h-3.5 w-3.5" />{paginatedSales.length} en esta página</Badge>
            </div>
          </CardHeader>
          <CardContent>
            {isLoading ? <Skeleton className="h-[420px]" /> : null}

            {!isLoading && paginatedSales.length > 0 ? (
              <>
              <div className="hidden overflow-hidden rounded-2xl border border-[var(--border)] lg:block">
                <Table className="table-fixed">
                  <TableHeader>
                    <TableRow className="bg-[#fbf8f6] hover:bg-[#fbf8f6]">
                      <TableHead className="w-[17%]">Venta</TableHead>
                      <TableHead className="w-[14%] text-right">Total</TableHead>
                      <TableHead className="w-[18%]">Cobro</TableHead>
                      <TableHead className="w-[21%]">Cliente y vendedor</TableHead>
                      <TableHead className="w-[20%]">Estado fiscal</TableHead>
                      <TableHead className="w-[10%] text-right">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paginatedSales.map((sale) => (
                      <TableRow
                        key={sale.id}
                        tabIndex={0}
                        className="cursor-pointer bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--primary)]"
                        onClick={() => setSelectedSaleId(sale.id)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            setSelectedSaleId(sale.id);
                          }
                        }}
                      >
                        <TableCell>
                          <p className="font-semibold text-[var(--foreground)]">{formatSaleDate(sale.createdAt)}</p>
                          <p className="mt-1 text-xs text-[var(--muted)]">
                            {formatSaleTime(sale.createdAt)} · {sale.historical?.number ?? (sale.ticketNumber ? `Ticket #${sale.ticketNumber}` : `#${sale.id.slice(-6).toUpperCase()}`)}
                          </p>
                        </TableCell>
                        <TableCell className="text-right font-bold tabular-nums text-[var(--foreground)]">
                          {formatCurrency(sale.total)}
                        </TableCell>
                        <TableCell>
                          <p className="font-medium text-[var(--foreground)]">{paymentLabel(sale)}</p>
                          <p className="mt-1 text-xs text-[var(--muted)]">
                            {sale.itemCount} {sale.itemCount === 1 ? "ítem" : "ítems"}
                            {sale.paymentMethod === "mixed" ? ` · ${sale.paymentBreakdown.length} medios` : ""}
                          </p>
                        </TableCell>
                        <TableCell>
                          <p className="truncate font-medium text-[var(--foreground)]">{sale.customer?.name ?? "Consumidor final"}</p>
                          <p className="mt-1 truncate text-xs text-[var(--muted)]">Vendedor: {sale.soldBy?.name ?? "Sin asignar"}</p>
                        </TableCell>
                        <TableCell>
                          <div className="space-y-2">
                            <Badge
                              variant={saleBadge(sale).variant}
                            >
                              {saleBadge(sale).label}
                            </Badge>
                            {!sale.historical && sale.billingStatus === "pending" ? (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={retryBilling.isPending && retryBilling.variables === sale.id}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void handleRetryBilling(sale.id);
                                }}
                              >
                                {retryBilling.isPending && retryBilling.variables === sale.id
                                  ? "Reintentando..."
                                  : "Reintentar"}
                              </Button>
                            ) : null}
                            {!sale.historical && sale.billingStatus === "not_applicable" ? (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={issueFiscalTicket.isPending && issueFiscalTicket.variables === sale.id}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void handleIssueFiscalTicket(sale.id);
                                }}
                              >
                                {issueFiscalTicket.isPending && issueFiscalTicket.variables === sale.id
                                  ? "Facturando..."
                                  : "Facturar"}
                              </Button>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button size="icon" variant="ghost" className="h-10 w-10" onClick={(event) => { event.stopPropagation(); setSelectedSaleId(sale.id); }} aria-label="Ver detalle" title="Ver detalle">
                              <Eye className="h-4 w-4" />
                            </Button>
                            {!sale.historical && <Button
                              size="icon"
                              variant="ghost"
                              className="h-10 w-10 hover:bg-[#fff1f0]"
                              disabled={deleteSale.isPending && deleteSale.variables === sale.id}
                              onClick={(event) => {
                                event.stopPropagation();
                                setSaleToDeleteId(sale.id);
                              }}
                              aria-label={`Eliminar venta ${sale.id}`}
                              title="Eliminar venta"
                            >
                              <Trash2 className="h-4 w-4 text-[var(--danger)]" />
                            </Button>}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="space-y-3 lg:hidden">
                {paginatedSales.map((sale) => (
                  <article
                    key={sale.id}
                    tabIndex={0}
                    role="button"
                    onClick={() => setSelectedSaleId(sale.id)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setSelectedSaleId(sale.id);
                      }
                    }}
                    className="rounded-2xl border border-[var(--border)] bg-white p-4 shadow-[var(--shadow-sm)] transition hover:border-[#e7bda7] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--ring)]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-medium text-[var(--muted)]">{formatSaleDate(sale.createdAt)} · {formatSaleTime(sale.createdAt)}{sale.historical && ` · ${sale.historical.number}`}</p>
                        <p className="mt-1 text-xl font-bold tabular-nums text-[var(--foreground)]">{formatCurrency(sale.total)}</p>
                      </div>
                      <Badge
                        variant={saleBadge(sale).variant}
                      >{saleBadge(sale).label}</Badge>
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                      <div><p className="text-xs text-[var(--muted)]">Medio de pago</p><p className="mt-1 font-medium">{paymentLabel(sale)}</p></div>
                      <div><p className="text-xs text-[var(--muted)]">Productos</p><p className="mt-1 font-medium">{sale.itemCount} {sale.itemCount === 1 ? "ítem" : "ítems"}</p></div>
                      <div className="col-span-2"><p className="text-xs text-[var(--muted)]">Cliente · vendedor</p><p className="mt-1 truncate font-medium">{sale.customer?.name ?? "Consumidor final"} · {sale.soldBy?.name ?? "Sin asignar"}</p></div>
                    </div>
                    <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border)] pt-3">
                      {!sale.historical && sale.billingStatus === "pending" ? (
                        <Button size="sm" variant="outline" disabled={retryBilling.isPending && retryBilling.variables === sale.id} onClick={(event) => { event.stopPropagation(); void handleRetryBilling(sale.id); }}>Reintentar</Button>
                      ) : null}
                      {!sale.historical && sale.billingStatus === "not_applicable" ? (
                        <Button size="sm" variant="outline" disabled={issueFiscalTicket.isPending && issueFiscalTicket.variables === sale.id} onClick={(event) => { event.stopPropagation(); void handleIssueFiscalTicket(sale.id); }}>Facturar</Button>
                      ) : null}
                      <Button size="sm" variant="ghost" onClick={(event) => { event.stopPropagation(); setSelectedSaleId(sale.id); }}><Eye className="h-4 w-4" />Ver detalle</Button>
                      {!sale.historical && <Button size="icon" variant="ghost" className="h-10 w-10 hover:bg-[#fff1f0]" onClick={(event) => { event.stopPropagation(); setSaleToDeleteId(sale.id); }} aria-label="Eliminar venta"><Trash2 className="h-4 w-4 text-[var(--danger)]" /></Button>}
                    </div>
                  </article>
                ))}
              </div>

              {historyTotal > SALES_PAGE_SIZE ? (
                <div className="mt-4 flex flex-col gap-3 border-t border-[var(--border)] pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-xs text-[var(--muted)]">
                    Mostrando {(safeCurrentPage - 1) * SALES_PAGE_SIZE + 1}–{Math.min(safeCurrentPage * SALES_PAGE_SIZE, historyTotal)} de {historyTotal}
                  </p>
                  <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" disabled={safeCurrentPage === 1} onClick={() => setCurrentPage(Math.max(1, safeCurrentPage - 1))}><ChevronLeft className="h-4 w-4" />Anterior</Button>
                    <span className="min-w-16 text-center text-xs font-semibold">{safeCurrentPage} de {totalPages}</span>
                    <Button variant="outline" size="sm" disabled={safeCurrentPage === totalPages} onClick={() => setCurrentPage(Math.min(totalPages, safeCurrentPage + 1))}>Siguiente<ChevronRight className="h-4 w-4" /></Button>
                  </div>
                </div>
              ) : null}
              </>
            ) : null}

            {!isLoading && !isError && historyTotal === 0 ? (
              <div className="rounded-[24px] border border-dashed border-[var(--border)] bg-white/72 p-6 text-sm text-[var(--muted)]">
                {range ? "No hay ventas en el período seleccionado." : "Todavía no hay ventas registradas."}
              </div>
            ) : null}

            {isError ? (
              <div className="rounded-[24px] border border-[rgba(212,61,51,0.16)] bg-[rgba(212,61,51,0.08)] p-4 text-sm text-[var(--danger)]">
                No se pudieron cargar las ventas desde la API.
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>

      {saleToDeleteId ? (
        <Modal label="Confirmar eliminación de venta" onClose={() => { if (!deleteSale.isPending) setSaleToDeleteId(null); }}>
          <ModalPanel className="max-w-md p-4 sm:p-6">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--muted)]">
              Confirmar eliminación
            </p>
            <h3 className="mt-2 text-lg font-semibold text-[var(--foreground)]">
              ¿Eliminar esta venta?
            </h3>
            <p className="mt-2 text-sm text-[var(--muted)]">
              Esta acción no se puede deshacer.
            </p>
            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setSaleToDeleteId(null)}
                disabled={deleteSale.isPending}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                className="border border-[#d43d33] bg-[#d43d33] text-white hover:bg-[#b9342c]"
                onClick={() => {
                  void handleDeleteSale();
                }}
                disabled={deleteSale.isPending}
              >
                {deleteSale.isPending ? "Eliminando..." : "Eliminar"}
              </Button>
            </div>
          </ModalPanel>
        </Modal>
      ) : null}

      {selectedSaleId && isHistorical ? <HistoricalSaleDetail id={selectedSaleId} onClose={closeSaleDetail} /> : null}

      {selectedSaleId && !isHistorical ? (
        <Modal label="Detalle de venta" onClose={closeSaleDetail}>
          <ModalPanel className="max-w-4xl p-3 sm:p-6">
            {saleDetail.data ? <ExcelExport
              options={{
                fileName: "detalle-venta",
                sheets: () => saleDetailSheets(saleDetail.data!),
              }}
            /> : null}
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--muted)]">
                  Detalle de venta
                </p>
                <h3 className="mt-2 text-2xl font-semibold text-[var(--foreground)]">
                  {selectedSaleId}
                </h3>
              </div>
              <Button variant="outline" onClick={closeSaleDetail}>
                Cerrar
              </Button>
            </div>

            {isSaleDetailLoading ? (
              <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
                <Card className="bg-white/95">
                  <CardHeader className="pb-3">
                    <CardTitle>Cargando detalle...</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <p className="text-sm text-[var(--muted)]">
                      Estamos trayendo los ítems, pagos y datos fiscales de la venta.
                    </p>
                    <div className="space-y-3">
                      <Skeleton className="h-12" />
                      <Skeleton className="h-12" />
                      <Skeleton className="h-12" />
                      <Skeleton className="h-12" />
                    </div>
                  </CardContent>
                </Card>

                <div className="space-y-4">
                  <Card className="bg-white/95">
                    <CardHeader className="pb-3">
                      <CardTitle>Resumen</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <Skeleton className="h-5" />
                      <Skeleton className="h-5" />
                      <Skeleton className="h-5" />
                      <Skeleton className="h-5" />
                      <Skeleton className="h-10" />
                    </CardContent>
                  </Card>

                  <Card className="bg-white/95">
                    <CardHeader className="pb-3">
                      <CardTitle>Acciones</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <Skeleton className="h-11" />
                      <Skeleton className="h-11" />
                    </CardContent>
                  </Card>
                </div>
              </div>
            ) : null}

            {saleDetail.isError ? (
              <Card className="mt-6 bg-white/95">
                <CardContent className="p-6 text-sm text-[var(--danger)]">
                  No se pudo cargar el detalle de la venta. Cerrá el modal e intentá abrirlo nuevamente.
                </CardContent>
              </Card>
            ) : null}

            {!isSaleDetailLoading && saleDetail.data ? (
              <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
                <Card className="bg-white/95">
                  <CardHeader className="pb-3">
                    <CardTitle>Ítems</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="max-w-full overflow-x-auto overscroll-x-contain">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Producto</TableHead>
                            <TableHead>Cantidad</TableHead>
                            <TableHead>Precio</TableHead>
                            <TableHead>Total</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {saleDetail.data.items.map((item) => (
                            <TableRow key={item.id}>
                              <TableCell>
                                <div>
                                  <p className="font-medium text-[var(--foreground)]">{item.name}</p>
                                  <p className="text-xs text-[var(--muted)]">
                                    {item.barcode || "Ítem manual"}
                                  </p>
                                </div>
                              </TableCell>
                              <TableCell>{item.quantity}</TableCell>
                              <TableCell>{formatCurrency(item.price)}</TableCell>
                              <TableCell>{formatCurrency(item.total)}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </CardContent>
                </Card>

                <div className="space-y-4">
                  <Card className="bg-white/95">
                    <CardHeader className="pb-3">
                      <CardTitle>Resumen</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3 text-sm">
                      <div className="flex items-center justify-between">
                        <span className="text-[var(--muted)]">Fecha</span>
                        <span>{formatDateTime(saleDetail.data.createdAt)}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[var(--muted)]">Nro. ticket</span>
                        <span>{saleDetail.data.ticketNumber ?? "Sin asignar"}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[var(--muted)]">Comprobante</span>
                        <span>
                          {saleDetail.data.invoiceType === "fiscal_ticket"
                            ? "Ticket fiscal"
                            : "Consumidor final"}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[var(--muted)]">Pago</span>
                        <span>{PAYMENT_LABELS[saleDetail.data.paymentMethod]}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[var(--muted)]">Usuario</span>
                        <span>{saleDetail.data.soldBy?.name || "Sin usuario"}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[var(--muted)]">Estado fiscal</span>
                        <div className="flex items-center gap-2">
                          <Badge
                            variant={BILLING_BADGES[saleDetail.data.billingStatus].variant}
                            tooltip={BILLING_BADGES[saleDetail.data.billingStatus].tooltip}
                          >
                            {BILLING_BADGES[saleDetail.data.billingStatus].label}
                          </Badge>
                          {saleDetail.data.billingStatus === "pending" ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={
                                retryBilling.isPending && retryBilling.variables === saleDetail.data.id
                              }
                              onClick={() => {
                                void handleRetryBilling(saleDetail.data.id);
                              }}
                            >
                              {retryBilling.isPending && retryBilling.variables === saleDetail.data.id
                                ? "Reintentando..."
                                : "Reintentar"}
                            </Button>
                          ) : null}
                          {saleDetail.data.billingStatus === "not_applicable" ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={
                                issueFiscalTicket.isPending &&
                                issueFiscalTicket.variables === saleDetail.data.id
                              }
                              onClick={() => {
                                void handleIssueFiscalTicket(saleDetail.data.id);
                              }}
                            >
                              {issueFiscalTicket.isPending &&
                              issueFiscalTicket.variables === saleDetail.data.id
                                ? "Facturando..."
                                : "Facturar"}
                            </Button>
                          ) : null}
                        </div>
                      </div>
                      {saleDetail.data.fiscalInvoice ? (
                        <>
                          <div className="flex items-center justify-between">
                            <span className="text-[var(--muted)]">Comprobante</span>
                            <span>{saleDetail.data.fiscalInvoice.voucherNumber}</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-[var(--muted)]">CAE</span>
                            <span>{saleDetail.data.fiscalInvoice.cae}</span>
                          </div>
                        </>
                      ) : null}
                      {saleDetail.data.billingError ? (
                        <div className="rounded-[18px] border border-[rgba(255,179,0,0.28)] bg-[rgba(255,179,0,0.12)] p-3 text-xs text-[var(--secondary-strong)]">
                          {saleDetail.data.billingError}
                        </div>
                      ) : null}
                      {saleDetail.data.discountAmount > 0 ? (
                        <>
                          <div className="flex items-center justify-between">
                            <span className="text-[var(--muted)]">Subtotal</span>
                            <span>{formatCurrency(saleDetail.data.subtotal)}</span>
                          </div>
                          <div className="flex items-center justify-between text-[var(--primary-strong)]">
                            <span>Descuento ({saleDetail.data.discountPercentage}%)</span>
                            <span>-{formatCurrency(saleDetail.data.discountAmount)}</span>
                          </div>
                        </>
                      ) : null}
                      <div className="flex items-center justify-between font-semibold text-[var(--foreground)]">
                        <span>Total</span>
                        <span>{formatCurrency(saleDetail.data.total)}</span>
                      </div>
                    </CardContent>
                  </Card>

                  <Card className="bg-white/95">
                    <CardHeader className="pb-3">
                      <CardTitle>Desglose de pago</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      {saleDetail.data.paymentBreakdown.map((entry) => (
                        <div key={`${entry.method}-${entry.amount}`} className="flex items-center justify-between text-sm">
                          <span className="text-[var(--muted)]">{PAYMENT_LABELS[entry.method]}</span>
                          <span>{formatCurrency(entry.amount)}</span>
                        </div>
                      ))}
                    </CardContent>
                  </Card>

                  <Card className="bg-white/95">
                    <CardHeader className="pb-3">
                      <CardTitle>Ticket</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="h-72 overflow-hidden rounded-[20px] border border-[var(--border)] bg-white">
                        {salePreviewUrl ? (
                          <iframe
                            ref={salePreviewIframeRef}
                            title="Vista previa ticket"
                            src={salePreviewUrl}
                            className="h-full w-full border-0"
                          />
                        ) : salePreviewHtml ? (
                          <iframe
                            ref={salePreviewIframeRef}
                            title="Vista previa ticket"
                            srcDoc={salePreviewHtml}
                            className="h-full w-full border-0"
                          />
                        ) : (
                          <div className="p-3 text-xs text-[var(--secondary)]">
                            Generando vista previa del ticket...
                          </div>
                        )}
                      </div>
                      <div className="grid gap-2">
                        {saleDetail.data.customer && (
                          <Button
                            variant="outline"
                            className="w-full"
                            onClick={async () => {
                              const printWindow = prepareDeliveryNotePrintWindow();
                              try {
                                await printDeliveryNote(saleDetail.data!, { printWindow });
                              } catch {
                                printWindow?.close();
                                toast.error("No se pudo generar el remito");
                              }
                            }}
                          >
                            Imprimir remito
                          </Button>
                        )}
                        <Button
                          className="w-full"
                          onClick={async () => {
                            if (salePreviewUrl || salePreviewHtml) {
                              try {
                                salePreviewIframeRef.current?.contentWindow?.focus();
                                salePreviewIframeRef.current?.contentWindow?.print();
                                return;
                              } catch {
                                // fallback below
                              }
                            }
                            const printed = await tryPrintSaleReceipt(saleDetail.data);
                            if (!printed) await downloadSaleReceiptPdf(saleDetail.data);
                          }}
                        >
                          {saleDetail.data.billingStatus === "billed" && saleDetail.data.invoiceType === "fiscal_ticket"
                            ? "Imprimir factura"
                            : "Imprimir ticket"}
                        </Button>
                        <Button
                          variant="outline"
                          className="w-full"
                          onClick={() => {
                            void downloadSaleReceiptPdf(saleDetail.data);
                          }}
                        >
                          Descargar PDF
                        </Button>
                        {arcaInvoiceUrl ? (
                          <Button
                            variant="ghost"
                            className="w-full"
                            onClick={() => window.open(arcaInvoiceUrl, "_blank", "noopener,noreferrer")}
                          >
                            Abrir PDF ARCA
                          </Button>
                        ) : null}
                      </div>
                    </CardContent>
                  </Card>
                </div>
              </div>
            ) : null}
          </ModalPanel>
        </Modal>
      ) : null}
    </AppShell>
  );
}
