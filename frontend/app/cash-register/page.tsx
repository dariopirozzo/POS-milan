"use client";


import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import { CashRegisterSummary } from "@/components/cash-register/cash-register-summary";
import { ClosureDetailModal } from "@/components/cash-register/closure-detail-modal";
import { getCashRegisterHistory } from "@/lib/api/cash-register";
import { CASH_REGISTER_PAYMENT_LABELS as PAYMENT_LABELS } from "@/lib/cash-register-detail";
import { AppShell } from "@/components/layout/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal, ModalPanel } from "@/components/ui/modal";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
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
  useCashRegisterOverview,
  useCashRegisterSummaryByRange,
  useCloseCashRegister,
  useDeleteCashRegisterClosure,
  useDeleteSupplierPayment,
  useOpenCashRegister,
  useRegisterSupplierPayment,
  useUpdateSupplierPayment,
} from "@/lib/hooks/use-cash-register";
import { useSaleDetail } from "@/lib/hooks/use-sales";
import { ApiError } from "@/lib/api/client";
import { createSaleReceiptPreview, downloadSaleReceiptPdf } from "@/lib/printing/sale-receipt";
import { formatCurrency } from "@/lib/utils";

function toDateInputValue(date: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(date);
}

function formatDateTime(value: string | null) {
  if (!value) return "-";

  return new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function formatApiError(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    return `${error.message} (HTTP ${error.status})`;
  }

  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }

  return fallback;
}

export default function CashRegisterPage() {
  const { data, isLoading, isError, error: overviewError } = useCashRegisterOverview();
  const closeCash = useCloseCashRegister();
  const deleteClosure = useDeleteCashRegisterClosure();
  const openCash = useOpenCashRegister();
  const registerSupplierPayment = useRegisterSupplierPayment();
  const updateSupplierPayment = useUpdateSupplierPayment();
  const deleteSupplierPayment = useDeleteSupplierPayment();

  const [openingCash, setOpeningCash] = useState("0");
  const [rangeFrom, setRangeFrom] = useState(() => toDateInputValue(new Date()));
  const [rangeTo, setRangeTo] = useState(() => toDateInputValue(new Date()));
  const [appliedRange, setAppliedRange] = useState<{ from: string; to: string } | null>(null);
  const [historyPage, setHistoryPage] = useState(1);
  const isFiltered = appliedRange !== null;

  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [isOpenCashModalOpen, setIsOpenCashModalOpen] = useState(false);
  const [supplierName, setSupplierName] = useState("");
  const [supplierAmount, setSupplierAmount] = useState("0");
  const [supplierMethod, setSupplierMethod] = useState<keyof typeof PAYMENT_LABELS>("cash");
  const [supplierNote, setSupplierNote] = useState("");
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);

  const [selectedSaleId, setSelectedSaleId] = useState<string | null>(null);
  const [selectedClosureId, setSelectedClosureId] = useState<string | null>(null);
  const [closureToDeleteId, setClosureToDeleteId] = useState<string | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<{ url: string; fileName: string } | null>(null);
  const previewCleanupRef = useRef<(() => void) | null>(null);
  const receiptIframeRef = useRef<HTMLIFrameElement | null>(null);

  const saleDetail = useSaleDetail(selectedSaleId);
  const today = toDateInputValue(new Date());
  const from = appliedRange?.from ?? today;
  const to = appliedRange?.to ?? today;
  const historyFrom = appliedRange?.from ?? "1970-01-01";
  const history = useQuery({
    queryKey: ["cash-register", "history", historyFrom, to, historyPage],
    queryFn: ({ signal }) => getCashRegisterHistory(historyFrom, to, historyPage, signal),
  });
  const closuresForView = history.data?.items ?? [];
  const totalShifts = history.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalShifts / 15));
  if (history.data && historyPage > totalPages) setHistoryPage(totalPages);

  const currentCycle = !isFiltered && data?.currentSession ? data.currentSessionSummary : null;
  const rangeSummary = useCashRegisterSummaryByRange(from, to, !isLoading && !currentCycle);
  const summary = currentCycle ?? rangeSummary.data;
  const period = currentCycle
    ? `Caja abierta desde ${formatDateTime(currentCycle.openedAt)}`
    : isFiltered ? `${from.split("-").reverse().join("/")} a ${to.split("-").reverse().join("/")}` : "Hoy";
  const archive = rangeSummary.data?.historicalCash;
  const salesWithoutSession = rangeSummary.data?.salesWithoutSession;

  useEffect(
    () => () => {
      previewCleanupRef.current?.();
      previewCleanupRef.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!saleDetail.data) {
      return;
    }

    let cancelled = false;

    createSaleReceiptPreview(saleDetail.data)
      .then((preview) => {
        if (cancelled) {
          preview.cleanup?.();
          return;
        }
        previewCleanupRef.current?.();
        previewCleanupRef.current = preview.cleanup ?? null;
        setReceiptPreview({ url: preview.url, fileName: preview.fileName });
      })
      .catch(() => {
        if (!cancelled) {
          setReceiptPreview(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [saleDetail.data]);

  const handleOpenCash = async () => {
    try {
      await openCash.mutateAsync({ openingCash: Number(openingCash || 0) });
      setOpeningCash("0");
      setIsOpenCashModalOpen(false);
      setAppliedRange(null);
      setHistoryPage(1);
      setRangeFrom(toDateInputValue(new Date()));
      setRangeTo(toDateInputValue(new Date()));
      toast.success("Caja abierta");
    } catch (error) {
      toast.error(formatApiError(error, "No se pudo abrir la caja"));
    }
  };

  const handleCloseCash = async () => {
    if (!data?.currentSession) {
      toast.error("No hay una caja abierta");
      return;
    }

    try {
      const closure = await closeCash.mutateAsync({
        sessionId: data.currentSession.id,
        payload: {},
      });
      setAppliedRange(null);
      setHistoryPage(1);
      setRangeFrom(toDateInputValue(new Date()));
      setRangeTo(toDateInputValue(new Date()));
      setSelectedClosureId(closure.id);
      toast.success("Caja cerrada");
    } catch (error) {
      toast.error(formatApiError(error, "No se pudo cerrar la caja"));
    }
  };

  const handleSaveExpense = async () => {
    if (!data?.currentSession) {
      toast.error("No hay una caja abierta");
      return;
    }

    if (!supplierName.trim()) {
      toast.error("Ingresá el proveedor");
      return;
    }

    try {
      const payload = {
        supplierName: supplierName.trim(),
        amount: Number(supplierAmount || 0),
        paymentMethod: supplierMethod,
        note: supplierNote.trim() || undefined,
      };

      if (editingExpenseId) {
        await updateSupplierPayment.mutateAsync({
          sessionId: data.currentSession.id,
          paymentId: editingExpenseId,
          payload,
        });
      } else {
        await registerSupplierPayment.mutateAsync({
          sessionId: data.currentSession.id,
          payload,
        });
      }
      setSupplierName("");
      setSupplierAmount("0");
      setSupplierMethod("cash");
      setSupplierNote("");
      setEditingExpenseId(null);
      setIsExpenseModalOpen(false);
      toast.success(editingExpenseId ? "Egreso actualizado" : "Egreso registrado");
    } catch (error) {
      toast.error(
        formatApiError(error, editingExpenseId ? "No se pudo actualizar el egreso" : "No se pudo registrar el egreso"),
      );
    }
  };

  const handleEditExpense = (expenseId: string) => {
    const expense = data?.currentSession?.supplierPayments.find((item) => item.id === expenseId);
    if (!expense) {
      toast.error("No se encontró el egreso seleccionado");
      return;
    }

    setSupplierName(expense.supplierName);
    setSupplierAmount(String(expense.amount));
    setSupplierMethod(expense.paymentMethod);
    setSupplierNote(expense.note ?? "");
    setEditingExpenseId(expense.id);
    setIsExpenseModalOpen(true);
  };

  const handleDeleteExpense = async (expenseId: string) => {
    if (!data?.currentSession) {
      toast.error("No hay una caja abierta");
      return;
    }

    if (!window.confirm("¿Eliminar este egreso? Esta acción no se puede deshacer.")) {
      return;
    }

    try {
      await deleteSupplierPayment.mutateAsync({
        sessionId: data.currentSession.id,
        paymentId: expenseId,
      });
      toast.success("Egreso eliminado");
    } catch (error) {
      toast.error(formatApiError(error, "No se pudo eliminar el egreso"));
    }
  };

  const resetDefaultView = () => {
    const today = toDateInputValue(new Date());
    setRangeFrom(today);
    setRangeTo(today);
    setAppliedRange(null);
    setHistoryPage(1);
  };

  const handleApplyFilter = () => {
    if (!rangeFrom || !rangeTo) {
      toast.error("Completá ambas fechas");
      return;
    }

    if (rangeFrom > rangeTo) {
      toast.error("La fecha desde no puede ser mayor a la fecha hasta");
      return;
    }

    setAppliedRange({ from: rangeFrom, to: rangeTo });
    setHistoryPage(1);
  };

  const closeExpenseModal = () => {
    setIsExpenseModalOpen(false);
    setEditingExpenseId(null);
  };

  const closeSaleDetail = () => {
    setSelectedSaleId(null);
    setReceiptPreview(null);
    previewCleanupRef.current?.();
    previewCleanupRef.current = null;
  };

  const closeClosureDetail = () => {
    setSelectedClosureId(null);
  };

  const handleDeleteClosure = async () => {
    if (!closureToDeleteId) {
      return;
    }

    try {
      await deleteClosure.mutateAsync(closureToDeleteId);
      if (selectedClosureId === closureToDeleteId) {
        closeClosureDetail();
      }
      setClosureToDeleteId(null);
      toast.success("Cierre eliminado.");
    } catch (error) {
      toast.error(formatApiError(error, "No se pudo eliminar el cierre."));
    }
  };

  const salePreviewSrc = receiptPreview?.url ?? null;

  return (
    <AppShell
      title="Gestión de caja"
      subtitle="Ingresos, egresos y cierres con lectura financiera inmediata"
      headerVariant="cash"
      headerBadge={data?.currentSession ? "Caja abierta" : "Caja cerrada"}
      headerBadgeTooltip={
        data?.currentSession
          ? "Hay una sesión de caja activa. Las ventas y egresos actuales se registran en esta sesión."
          : "No hay una sesión de caja activa. Al iniciar una venta, la caja puede abrirse automáticamente."
      }
    >
      {isLoading ? (
        <div className="space-y-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <div className="grid gap-3 md:grid-cols-2">
            <Skeleton className="h-60" />
            <Skeleton className="h-60" />
          </div>
          <Skeleton className="h-96" />
        </div>
      ) : null}

      {!isLoading ? (
        <div className="space-y-5">
          <Card className="border-[#d6ebe3] bg-[linear-gradient(145deg,#ffffff,#f2faf6)]">
            <CardContent className="p-4 sm:p-5">
              <div className="grid gap-4 2xl:grid-cols-[minmax(0,1fr)_auto] 2xl:items-center">
                <div className="grid min-w-0 gap-3 sm:grid-cols-[auto_minmax(0,1fr)] xl:grid-cols-[auto_minmax(320px,1fr)_auto_auto] xl:items-center">
                <div className="flex items-center sm:self-stretch xl:self-auto">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#dff7ee] text-[#176b52]">
                    <Wallet className="h-5 w-5" />
                  </div>
                </div>

                <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center sm:grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,1fr)] gap-2 rounded-xl border border-[var(--border)] bg-white/80 px-3 py-2">
                  <CalendarDays className="h-4 w-4 shrink-0 text-[var(--muted)]" />
                  <Input
                    type="date"
                    value={rangeFrom}
                    onChange={(e) => setRangeFrom(e.target.value)}
                    aria-label="Fecha desde"
                    className="h-9 min-w-0 border-0 bg-transparent p-0 shadow-none"
                  />
                  <span className="text-xs text-[var(--muted)]">a</span>
                  <Input
                    type="date"
                    value={rangeTo}
                    onChange={(e) => setRangeTo(e.target.value)}
                    aria-label="Fecha hasta"
                    className="h-9 min-w-0 border-0 bg-transparent p-0 shadow-none"
                  />
                </div>

                <Button variant="outline" className="h-11 w-full px-5 xl:w-auto" onClick={handleApplyFilter}>
                  Filtrar
                </Button>

                <Button variant="outline" className="h-11 w-full px-5 xl:w-auto" onClick={resetDefaultView}>
                  <RotateCcw className="h-4 w-4" />Limpiar filtro
                </Button>
                </div>

                <div className="grid gap-2 sm:grid-cols-2 2xl:justify-self-end">
                  <Button
                    className="h-11 w-full px-6 sm:min-w-[150px]"
                    onClick={data?.currentSession ? handleCloseCash : () => setIsOpenCashModalOpen(true)}
                    disabled={data?.currentSession ? closeCash.isPending : openCash.isPending}
                  >
                    {data?.currentSession ? "Cerrar Caja" : "Abrir Caja"}
                  </Button>
                  <Button
                    className="h-11 w-full border border-[#e9a58f] bg-[#fff0ea] px-5 text-[#9d4629] shadow-none hover:bg-[#ffe3d9] sm:min-w-[180px]"
                    onClick={() => {
                      if (!data?.currentSession) {
                        toast.error("No hay una caja abierta");
                        return;
                      }
                      setEditingExpenseId(null);
                      setSupplierName("");
                      setSupplierAmount("0");
                      setSupplierMethod("cash");
                      setSupplierNote("");
                      setIsExpenseModalOpen(true);
                    }}
                  >
                    <Plus className="h-4 w-4" />Registrar egreso
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          <>
              {summary ? (
                <CashRegisterSummary summary={summary} period={period} />
              ) : rangeSummary.isError ? (
                <Card>
                  <CardContent role="alert" className="flex flex-wrap items-center gap-3 p-4">
                    <p className="text-sm text-[var(--danger)]">No se pudo cargar el resumen de caja.</p>
                    <Button variant="outline" size="sm" onClick={() => void rangeSummary.refetch()}>Reintentar</Button>
                  </CardContent>
                </Card>
              ) : (
                <div role="status" aria-label="Cargando resumen de caja" className="space-y-3">
                  <Skeleton className="h-24" />
                  <div className="grid gap-3 md:grid-cols-2"><Skeleton className="h-60" /><Skeleton className="h-60" /></div>
                </div>
              )}

              {isFiltered && (archive?.orders?.count || salesWithoutSession?.count) ? (
                <Card className="border-[var(--whole-wheat)] bg-white">
                  <CardHeader className="pb-3"><CardTitle className="text-lg">Composición del total vendido</CardTitle></CardHeader>
                  <CardContent className="space-y-3 text-sm">
                    {archive && archive.orders?.count > 0 && (
                      <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2">
                        <dt>Notas de pedido · {archive.orders.count}</dt>
                        <dd className="text-right font-semibold tabular-nums">{formatCurrency(archive.orders.total)}</dd>
                        <dt className="pl-3 text-[var(--muted)]">De esas notas, con cliente identificado · {archive.ordersWithCustomer.count}</dt>
                        <dd className="text-right tabular-nums">{formatCurrency(archive.ordersWithCustomer.total)}</dd>
                        {archive.orderSeries?.map(row => (
                          <div key={row.series ?? "sin-serie"} className="col-span-2 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3">
                            <dt className="pl-3 text-[var(--muted)]">
                              {row.series ? `Serie ${row.series}` : "Serie sin identificar"}
                              {` · ${row.count} notas · ${row.withCustomer} con cliente`}
                            </dt>
                            <dd className="text-right tabular-nums">{formatCurrency(row.total)}</dd>
                          </div>
                        ))}
                        <dt>Facturas históricas, netas de notas de crédito</dt>
                        <dd className="text-right tabular-nums">{formatCurrency(archive.salesTotal - archive.orders.total)}</dd>
                        {(rangeSummary.data?.salesCount ?? 0) > 0 && (
                          <><dt>Ventas registradas en Milan</dt><dd className="text-right tabular-nums">{formatCurrency(rangeSummary.data?.salesTotal ?? 0)}</dd></>
                        )}
                      </dl>
                    )}
                    {salesWithoutSession && salesWithoutSession.count > 0 && (
                      <p className="text-[var(--muted)]">
                        Dentro de las ventas de Milan, {salesWithoutSession.count} sin sesión de caja vinculada por {formatCurrency(salesWithoutSession.total)}.
                      </p>
                    )}
                  </CardContent>
                </Card>
              ) : null}

              <Card className="rounded-3xl border-[var(--border)] bg-white/95">
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between gap-3">
                    <CardTitle>Egresos de caja abierta</CardTitle>
                    <span className="text-sm text-[var(--muted)]">
                      {data?.currentSession?.supplierPayments.length ?? 0} movimientos
                    </span>
                  </div>
                </CardHeader>
                <CardContent>
                  {data?.currentSession?.supplierPayments?.length ? (
                    <div className="max-w-full overflow-x-auto overscroll-x-contain rounded-2xl border border-[var(--border)]">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Fecha</TableHead>
                            <TableHead>Proveedor</TableHead>
                            <TableHead>Medio</TableHead>
                            <TableHead>Motivo</TableHead>
                            <TableHead>Monto</TableHead>
                            <TableHead className="text-right">Acciones</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {data.currentSession.supplierPayments
                            .slice()
                            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
                            .map((expense) => (
                              <TableRow key={expense.id}>
                                <TableCell>{formatDateTime(expense.createdAt)}</TableCell>
                                <TableCell>{expense.supplierName}</TableCell>
                                <TableCell>{PAYMENT_LABELS[expense.paymentMethod]}</TableCell>
                                <TableCell>{expense.note?.trim() || "-"}</TableCell>
                                <TableCell className="font-semibold text-[var(--danger)]">
                                  -{formatCurrency(expense.amount)}
                                </TableCell>
                                <TableCell className="text-right">
                                  <div className="inline-flex items-center gap-1">
                                    <Button
                                      type="button"
                                      size="icon"
                                      variant="ghost"
                                      className="h-9 w-9"
                                      onClick={() => handleEditExpense(expense.id)}
                                      aria-label={`Editar egreso ${expense.id}`}
                                      title="Editar egreso"
                                    >
                                      <Pencil className="h-4 w-4" />
                                    </Button>
                                    <Button
                                      type="button"
                                      size="icon"
                                      variant="ghost"
                                      className="h-9 w-9"
                                      disabled={
                                        deleteSupplierPayment.isPending &&
                                        deleteSupplierPayment.variables?.paymentId === expense.id
                                      }
                                      onClick={() => {
                                        void handleDeleteExpense(expense.id);
                                      }}
                                      aria-label={`Eliminar egreso ${expense.id}`}
                                      title="Eliminar egreso"
                                    >
                                      <Trash2 className="h-4 w-4 text-[var(--danger)]" />
                                    </Button>
                                  </div>
                                </TableCell>
                              </TableRow>
                            ))}
                        </TableBody>
                      </Table>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-5 text-sm text-[var(--muted)]">
                      No hay egresos para la caja abierta.
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card className="rounded-3xl border-[var(--border)] bg-white/95">
                <CardHeader className="pb-3">
                  <div className="flex items-center gap-2">
                    <Clock3 className="h-5 w-5 text-[var(--primary-strong)]" />
                    <CardTitle>Historial de caja</CardTitle>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="mb-3 flex items-center justify-between text-sm text-[var(--muted)]">
                    <span>{appliedRange ? `${from} a ${to}` : "Todos los períodos"}</span>
                    <span>{totalShifts} turnos</span>
                  </div>

                  {history.isPending ? <Skeleton className="h-40" /> : history.isError ? (
                    <p role="alert">No se pudo cargar el historial de caja. <button onClick={() => void history.refetch()}>Reintentar</button></p>
                  ) : closuresForView.length ? (
                    <div className="max-w-full overflow-x-auto overscroll-x-contain rounded-2xl border border-[var(--border)]">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Sesión</TableHead>
                            <TableHead>Abierta</TableHead>
                            <TableHead>Cerrada</TableHead>
                            <TableHead>Apertura</TableHead>
                            <TableHead>Ventas del turno</TableHead>
                            <TableHead>Importe de cierre</TableHead>
                            <TableHead>Detalle</TableHead>
                            <TableHead className="text-right">Acciones</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {closuresForView.map((closure) => {
                            return (
                              <TableRow key={closure.id}>
                                <TableCell>
                                  <Badge variant="outline" tooltip="Identificador abreviado de esta sesión de caja.">#{closure.historical ? closure.number : closure.id.slice(-4).toUpperCase()}</Badge>
                                </TableCell>
                                <TableCell>{formatDateTime(closure.openedAt)}</TableCell>
                                <TableCell>{closure.closedAt ? formatDateTime(closure.closedAt) : "Sin cierre registrado"}</TableCell>
                                <TableCell>{formatCurrency(closure.openingCash)}</TableCell>
                                <TableCell>{closure.historical ? "—" : formatCurrency(closure.salesTotal)}</TableCell>
                                <TableCell className="font-semibold">{closure.actualCash == null ? "—" : formatCurrency(closure.actualCash)}</TableCell>
                                <TableCell>
                                  <Button type="button" variant="outline" size="sm" onClick={() => setSelectedClosureId(closure.id)}>
                                    Ver detalle
                                  </Button>
                                </TableCell>
                                <TableCell className="text-right">
                                  {!closure.historical && <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    className="h-9 w-9"
                                    disabled={deleteClosure.isPending && deleteClosure.variables === closure.id}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      setClosureToDeleteId(closure.id);
                                    }}
                                    aria-label={`Eliminar cierre ${closure.id}`}
                                    title="Eliminar cierre"
                                  >
                                    <Trash2 className="h-4 w-4 text-[var(--danger)]" />
                                  </Button>}
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-5 text-sm text-[var(--muted)]">
                      No hay turnos en el rango seleccionado.
                    </div>
                  )}
                  {totalPages > 1 && (
                    <nav aria-label="Páginas del historial de caja" className="mt-4 flex flex-wrap items-center justify-end gap-2">
                      <Button variant="outline" size="sm" disabled={historyPage <= 1} onClick={() => setHistoryPage(historyPage - 1)}><ChevronLeft className="h-4 w-4" />Anterior</Button>
                      <span className="text-sm">{historyPage} de {totalPages}</span>
                      <Button variant="outline" size="sm" disabled={historyPage >= totalPages} onClick={() => setHistoryPage(historyPage + 1)}>Siguiente<ChevronRight className="h-4 w-4" /></Button>
                    </nav>
                  )}
                </CardContent>
              </Card>
          </>

          {isError ? (
            <Card>
              <CardContent className="p-4 text-sm text-[var(--danger)]">
                {formatApiError(overviewError, "No se pudieron cargar los datos de caja.")}
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {isExpenseModalOpen ? (
        <Modal label="Registrar o editar egreso" onClose={closeExpenseModal}>
          <ModalPanel className="max-w-xl p-4 sm:p-5">
            <h3 className="text-lg font-semibold text-[var(--foreground)]">
              {editingExpenseId ? "Editar egreso" : "Registrar egreso"}
            </h3>
            <p className="mt-1 text-sm text-[var(--muted)]">Este egreso impacta en caja y en el ticket de cierre.</p>

            <div className="mt-4 space-y-3">
              <Input placeholder="Proveedor" value={supplierName} onChange={(e) => setSupplierName(e.target.value)} />
              <Input
                type="number"
                step="0.01"
                min="0"
                placeholder="Monto"
                value={supplierAmount}
                onChange={(e) => setSupplierAmount(e.target.value)}
              />
              <Select value={supplierMethod} onChange={(e) => setSupplierMethod(e.target.value as keyof typeof PAYMENT_LABELS)}>
                <option value="cash">Efectivo</option>
                <option value="transfer">Transferencia</option>
                <option value="credit_card">Tarjeta crédito</option>
                <option value="debit_card">Tarjeta débito</option>
              </Select>
              <Input
                placeholder="Motivo del egreso (opcional)"
                aria-label="Motivo del egreso (opcional)"
                value={supplierNote}
                onChange={(e) => setSupplierNote(e.target.value)}
              />
            </div>

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={closeExpenseModal}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                onClick={handleSaveExpense}
                disabled={registerSupplierPayment.isPending || updateSupplierPayment.isPending}
              >
                {editingExpenseId ? "Guardar cambios" : "Guardar egreso"}
              </Button>
            </div>
          </ModalPanel>
        </Modal>
      ) : null}

      {isOpenCashModalOpen ? (
        <Modal label="Abrir caja" onClose={() => setIsOpenCashModalOpen(false)}>
          <ModalPanel className="max-w-md p-4 sm:p-5">
            <h3 className="text-lg font-semibold text-[var(--foreground)]">Abrir caja</h3>
            <p className="mt-1 text-sm text-[var(--muted)]">Ingresá el monto inicial para abrir la caja.</p>
            <div className="mt-4">
              <Input
                type="number"
                min="0"
                step="0.01"
                value={openingCash}
                onChange={(e) => setOpeningCash(e.target.value)}
                placeholder="Caja inicial"
              />
            </div>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setIsOpenCashModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="button" onClick={handleOpenCash} disabled={openCash.isPending}>
                Abrir caja
              </Button>
            </div>
          </ModalPanel>
        </Modal>
      ) : null}

      {closureToDeleteId ? (
        <Modal label="Confirmar eliminación de cierre" onClose={() => { if (!deleteClosure.isPending) setClosureToDeleteId(null); }}>
          <ModalPanel className="max-w-md p-4 sm:p-6">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--muted)]">
              Confirmar eliminación
            </p>
            <h3 className="mt-2 text-lg font-semibold text-[var(--foreground)]">
              ¿Eliminar este cierre?
            </h3>
            <p className="mt-2 text-sm text-[var(--muted)]">
              Esta acción no se puede deshacer.
            </p>
            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setClosureToDeleteId(null)}
                disabled={deleteClosure.isPending}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                className="border border-[#d43d33] bg-[#d43d33] text-white hover:bg-[#b9342c]"
                onClick={() => {
                  void handleDeleteClosure();
                }}
                disabled={deleteClosure.isPending}
              >
                {deleteClosure.isPending ? "Eliminando..." : "Eliminar"}
              </Button>
            </div>
          </ModalPanel>
        </Modal>
      ) : null}

      {selectedClosureId && (
        <ClosureDetailModal key={selectedClosureId} id={selectedClosureId} onClose={closeClosureDetail} />
      )}

      {selectedSaleId ? (
        <Modal label="Detalle de venta y ticket" onClose={closeSaleDetail}>
          <ModalPanel className="flex h-full max-w-6xl flex-col overflow-hidden">
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] p-3 sm:px-5 sm:py-4">
              <div>
                <p className="text-sm font-semibold text-[var(--foreground)]">Detalle de venta y ticket</p>
                <p className="text-xs text-[var(--muted)]">{saleDetail.data ? `Venta ${saleDetail.data.id.slice(-8).toUpperCase()}` : "Cargando..."}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    try {
                      receiptIframeRef.current?.contentWindow?.focus();
                      receiptIframeRef.current?.contentWindow?.print();
                    } catch {
                      if (salePreviewSrc) {
                        window.open(salePreviewSrc, "_blank", "noopener,noreferrer");
                      }
                    }
                  }}
                  disabled={!salePreviewSrc}
                >
                  Imprimir
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={async () => {
                    if (saleDetail.data) {
                      await downloadSaleReceiptPdf(saleDetail.data);
                    }
                  }}
                  disabled={!saleDetail.data}
                >
                  Descargar
                </Button>
                <Button type="button" onClick={closeSaleDetail}>Cerrar</Button>
              </div>
            </div>

            {saleDetail.isLoading ? (
              <div className="min-h-0 flex-1 p-4">
                <Skeleton className="h-full" />
              </div>
            ) : null}

            {!saleDetail.isLoading && salePreviewSrc ? (
              <iframe ref={receiptIframeRef} title="Vista previa de ticket" src={salePreviewSrc} className="min-h-0 w-full flex-1 border-0" />
            ) : null}

            {!saleDetail.isLoading && !salePreviewSrc ? (
              <div className="p-6 text-sm text-[var(--muted)]">No se pudo generar la vista previa del ticket para esta venta.</div>
            ) : null}
          </ModalPanel>
        </Modal>
      ) : null}
    </AppShell>
  );
}
