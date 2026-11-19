"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarDays,
  CircleDollarSign,
  Clock3,
  HandCoins,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import { AppShell } from "@/components/layout/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
  useCashRegisterClosures,
  useCashRegisterClosureDetail,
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
import {
  buildCashRegisterClosureReceiptHtml,
  downloadCashRegisterClosureReceiptPdf,
} from "@/lib/printing/cash-register-closure-receipt";
import { createSaleReceiptPreview, downloadSaleReceiptPdf } from "@/lib/printing/sale-receipt";
import { formatCurrency } from "@/lib/utils";

const PAYMENT_LABELS = {
  cash: "Efectivo",
  transfer: "Transferencia",
  credit_card: "Tarjeta de crédito",
  debit_card: "Débito",
} as const;

function toDateInputValue(date: Date) {
  const tzOffsetMs = date.getTimezoneOffset() * 60 * 1000;
  return new Date(date.getTime() - tzOffsetMs).toISOString().slice(0, 10);
}

function formatDateTime(value: string | null) {
  if (!value) return "-";

  return new Intl.DateTimeFormat("es-AR", {
    day: "2-digit",
    month: "short",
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

function sumPaymentTotals(totals: Record<string, number> | null | undefined) {
  return Object.values(totals ?? {}).reduce((sum, value) => sum + Number(value ?? 0), 0);
}

export default function CashRegisterPage() {
  const { data, isLoading, isError, error: overviewError } = useCashRegisterOverview();
  const { data: allClosures } = useCashRegisterClosures();
  const closeCash = useCloseCashRegister();
  const deleteClosure = useDeleteCashRegisterClosure();
  const openCash = useOpenCashRegister();
  const registerSupplierPayment = useRegisterSupplierPayment();
  const updateSupplierPayment = useUpdateSupplierPayment();
  const deleteSupplierPayment = useDeleteSupplierPayment();

  const [openingCash, setOpeningCash] = useState("0");
  const [rangeFrom, setRangeFrom] = useState(() => toDateInputValue(new Date()));
  const [rangeTo, setRangeTo] = useState(() => toDateInputValue(new Date()));
  const [isFiltered, setIsFiltered] = useState(false);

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
  const closureIframeRef = useRef<HTMLIFrameElement | null>(null);

  const saleDetail = useSaleDetail(selectedSaleId);
  const closureDetail = useCashRegisterClosureDetail(selectedClosureId);

  const shouldQueryRange = Boolean(rangeFrom && rangeTo) && (isFiltered || Boolean(data?.currentSession));
  const rangeSummary = useCashRegisterSummaryByRange(rangeFrom, rangeTo, shouldQueryRange);

  const showData = isFiltered || Boolean(data?.currentSession);

  const closuresForView = useMemo(() => {
    if (isFiltered) {
      return rangeSummary.data?.closures ?? [];
    }

    return allClosures ?? [];
  }, [allClosures, isFiltered, rangeSummary.data?.closures]);

  const soldTotal = showData ? (rangeSummary.data?.salesTotal ?? 0) : 0;
  const openingTotal = showData ? (rangeSummary.data?.openingTotal ?? 0) : 0;
  const expenseTotal = showData ? (rangeSummary.data?.expenseTotal ?? 0) : 0;
  const cashTotal = showData ? (rangeSummary.data?.cashNet ?? 0) : 0;

  const closurePreviewUrl = useMemo(() => {
    if (!closureDetail.data) {
      return null;
    }

    const html = buildCashRegisterClosureReceiptHtml(closureDetail.data);
    const blob = new Blob([html], { type: "text/html" });
    return URL.createObjectURL(blob);
  }, [closureDetail.data]);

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

  useEffect(() => {
    return () => {
      if (closurePreviewUrl) {
        URL.revokeObjectURL(closurePreviewUrl);
      }
    };
  }, [closurePreviewUrl]);

  const handleOpenCash = async () => {
    try {
      await openCash.mutateAsync({ openingCash: Number(openingCash || 0) });
      setOpeningCash("0");
      setIsOpenCashModalOpen(false);
      setIsFiltered(false);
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
      await closeCash.mutateAsync({
        sessionId: data.currentSession.id,
        payload: {},
      });
      setIsFiltered(false);
      setRangeFrom(toDateInputValue(new Date()));
      setRangeTo(toDateInputValue(new Date()));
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
    setIsFiltered(false);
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

    setIsFiltered(true);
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

  const salePreviewSrc = saleDetail.data?.fiscalInvoice?.pdfUrl || receiptPreview?.url || null;
  const closureExpenseTotal = sumPaymentTotals(closureDetail.data?.supplierPaymentTotals);
  const closureCashAtClose = (closureDetail.data?.openingCash ?? 0) - closureExpenseTotal;
  const closureTotalCash = (closureDetail.data?.salesTotal ?? 0) + closureCashAtClose;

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
          <div className="grid gap-4 md:grid-cols-3">
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Skeleton className="h-80" />
            <Skeleton className="h-80" />
          </div>
          <Skeleton className="h-96" />
        </div>
      ) : null}

      {!isLoading && (!shouldQueryRange || !rangeSummary.isLoading) ? (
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

                <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 rounded-xl border border-[var(--border)] bg-white/80 px-3 py-2">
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
              <div className={`grid gap-4 sm:grid-cols-2 ${isFiltered ? "xl:grid-cols-2" : "xl:grid-cols-5"}`}>
                <Card className="border-[#d6ebe3] bg-[linear-gradient(145deg,#ffffff,#eff9f5)] xl:col-span-1">
                  <CardContent className="p-6">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">Total vendido</p>
                      <p className="mt-2 text-2xl font-bold text-[#176b52]">{formatCurrency(soldTotal)}</p>
                      </div>
                      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#dff7ee] text-[#176b52]"><CircleDollarSign className="h-5 w-5" /></span>
                    </div>
                  </CardContent>
                </Card>

                {!isFiltered ? (
                  <>
                    <Card className="border-[var(--whole-wheat)] bg-[linear-gradient(145deg,#ffffff,var(--eucalyptus-soft))]">
                      <CardContent className="p-6">
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">Caja inicial</p>
                          <p className="mt-2 text-2xl font-bold text-[var(--success)]">+{formatCurrency(openingTotal)}</p>
                        </div>
                      </CardContent>
                    </Card>

                    <Card className="border-[#f4dfd3] bg-[linear-gradient(145deg,#ffffff,#fff5f0)]">
                      <CardContent className="p-6">
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">Egresos</p>
                          <p className="mt-2 text-2xl font-bold text-[#b85d30]">-{formatCurrency(expenseTotal)}</p>
                        </div>
                      </CardContent>
                    </Card>

                    <Card className="border-[var(--whole-wheat)] bg-[linear-gradient(145deg,#ffffff,var(--peach-soft))]">
                      <CardContent className="p-6">
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">Caja total</p>
                          <p className="mt-2 text-2xl font-bold text-[var(--primary-strong)]">{formatCurrency(cashTotal)}</p>
                        </div>
                      </CardContent>
                    </Card>
                  </>
                ) : null}

                <Card className="border-[var(--whole-wheat)] bg-[linear-gradient(145deg,#ffffff,var(--eucalyptus-soft))]">
                  <CardContent className="p-6">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">Cantidad de ventas</p>
                      <p className="mt-2 text-2xl font-bold text-[var(--success)]">{showData ? (rangeSummary.data?.salesCount ?? 0) : 0}</p>
                    </div>
                  </CardContent>
                </Card>
              </div>

              <div>
                <div className="grid gap-4 lg:grid-cols-2">
                <Card className="border-[#d6ebe3] bg-white/95">
                  <CardHeader className="pb-1">
                    <div className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#dff7ee] text-[#176b52]"><HandCoins className="h-5 w-5" /></span><CardTitle className="text-lg">Ingresos por medio de pago</CardTitle></div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {Object.entries(PAYMENT_LABELS).map(([method, label]) => (
                      <div key={method} className="flex items-center justify-between">
                        <span className="text-sm text-[var(--muted)]">{label}</span>
                        <span className="text-base font-semibold text-[var(--foreground)]">
                          {formatCurrency(rangeSummary.data?.paymentTotals?.[method as keyof typeof PAYMENT_LABELS] ?? 0)}
                        </span>
                      </div>
                    ))}
                  </CardContent>
                </Card>

                <Card className="border-[#f4dfd3] bg-white/95">
                  <CardHeader className="pb-1">
                    <CardTitle className="text-lg">Egresos por medio de pago</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {Object.entries(PAYMENT_LABELS).map(([method, label]) => (
                      <div key={method} className="flex items-center justify-between">
                        <span className="text-sm text-[var(--muted)]">{label}</span>
                        <span className="text-base font-semibold text-[var(--foreground)]">
                          {formatCurrency(rangeSummary.data?.supplierPaymentTotals?.[method as keyof typeof PAYMENT_LABELS] ?? 0)}
                        </span>
                      </div>
                    ))}
                  </CardContent>
                </Card>
                </div>
              </div>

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
                    <div className="overflow-x-auto rounded-2xl border border-[var(--border)]">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Fecha</TableHead>
                            <TableHead>Proveedor</TableHead>
                            <TableHead>Medio</TableHead>
                            <TableHead>Nota</TableHead>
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
                    <CardTitle>Historial de Cierres</CardTitle>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="mb-3 flex items-center justify-between text-sm text-[var(--muted)]">
                    <span>{rangeFrom} a {rangeTo}</span>
                    <span>{closuresForView.length} cierres</span>
                  </div>

                  {closuresForView.length ? (
                    <div className="overflow-x-auto rounded-2xl border border-[var(--border)]">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Sesión</TableHead>
                            <TableHead>Abierta</TableHead>
                            <TableHead>Cerrada</TableHead>
                            <TableHead>Ventas</TableHead>
                            <TableHead>Caja al cierre</TableHead>
                            <TableHead>Total</TableHead>
                            <TableHead>Detalle</TableHead>
                            <TableHead className="text-right">Acciones</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {closuresForView.map((closure) => {
                            const closureExpenseTotal = sumPaymentTotals(closure.supplierPaymentTotals);
                            const closureCashAtClose = closure.openingCash - closureExpenseTotal;
                            const closureTotalCash = closure.salesTotal + closureCashAtClose;

                            return (
                              <TableRow key={closure.id}>
                                <TableCell>
                                  <Badge variant="outline" tooltip="Identificador abreviado de esta sesión de caja.">#{closure.id.slice(-4).toUpperCase()}</Badge>
                                </TableCell>
                                <TableCell>{formatDateTime(closure.openedAt)}</TableCell>
                                <TableCell>{formatDateTime(closure.closedAt)}</TableCell>
                                <TableCell>{formatCurrency(closure.salesTotal)}</TableCell>
                                <TableCell>{formatCurrency(closureCashAtClose)}</TableCell>
                                <TableCell>
                                  <span className="font-semibold text-[var(--foreground)]">{formatCurrency(closureTotalCash)}</span>
                                </TableCell>
                                <TableCell>
                                  <Button type="button" variant="outline" size="sm" onClick={() => setSelectedClosureId(closure.id)}>
                                    Ver detalle
                                  </Button>
                                </TableCell>
                                <TableCell className="text-right">
                                  <Button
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
                                  </Button>
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-5 text-sm text-[var(--muted)]">
                      No hay cierres en el rango seleccionado.
                    </div>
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

      {!isLoading && shouldQueryRange && rangeSummary.isLoading ? (
        <div className="space-y-4" aria-label="Cargando resumen de caja">
          <div className="grid gap-4 md:grid-cols-3"><Skeleton className="h-28" /><Skeleton className="h-28" /><Skeleton className="h-28" /></div>
          <Skeleton className="h-96" />
        </div>
      ) : null}

      {isExpenseModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-xl rounded-2xl border border-[var(--border)] bg-white p-5 shadow-xl">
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
                placeholder="Nota (opcional)"
                value={supplierNote}
                onChange={(e) => setSupplierNote(e.target.value)}
              />
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setIsExpenseModalOpen(false);
                  setEditingExpenseId(null);
                }}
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
          </div>
        </div>
      ) : null}

      {isOpenCashModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-white p-5 shadow-xl">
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
            <div className="mt-5 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setIsOpenCashModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="button" onClick={handleOpenCash} disabled={openCash.isPending}>
                Abrir caja
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {closureToDeleteId ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(28,39,39,0.42)] p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-[28px] border border-[var(--border)] bg-[rgba(248,251,248,0.98)] p-6 shadow-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--muted)]">
              Confirmar eliminación
            </p>
            <h3 className="mt-2 text-lg font-semibold text-[var(--foreground)]">
              ¿Eliminar este cierre?
            </h3>
            <p className="mt-2 text-sm text-[var(--muted)]">
              Esta acción no se puede deshacer.
            </p>
            <div className="mt-6 flex justify-end gap-2">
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
          </div>
        </div>
      ) : null}

      {selectedClosureId ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="flex h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-[var(--border)] bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
              <div>
                <p className="text-sm font-semibold text-[var(--foreground)]">Detalle de cierre</p>
                <p className="text-xs text-[var(--muted)]">
                  {closureDetail.data ? `Sesión #${closureDetail.data.id.slice(-4).toUpperCase()}` : "Cargando..."}
                </p>
              </div>
              <Button type="button" onClick={closeClosureDetail}>Cerrar</Button>
            </div>

            <div className="grid h-full gap-4 overflow-y-auto p-5 lg:grid-cols-[1.1fr_0.9fr]">
              <Card className="rounded-3xl border-[var(--border)]">
                <CardHeader className="pb-2">
                  <CardTitle>Resumen</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-base">
                  <div className="flex items-center justify-between"><span className="text-[var(--muted)]">Abierta</span><span>{formatDateTime(closureDetail.data?.openedAt ?? null)}</span></div>
                  <div className="flex items-center justify-between"><span className="text-[var(--muted)]">Cerrada</span><span>{formatDateTime(closureDetail.data?.closedAt ?? null)}</span></div>
                  <div className="flex items-center justify-between"><span className="text-[var(--muted)]">Abierta por</span><span>{closureDetail.data?.openedBy?.name ?? "-"}</span></div>
                  <div className="flex items-center justify-between"><span className="text-[var(--muted)]">Cerrada por</span><span>{closureDetail.data?.closedBy?.name ?? "-"}</span></div>
                  <div className="flex items-center justify-between"><span className="text-[var(--muted)]">Total vendido</span><span>{formatCurrency(closureDetail.data?.salesTotal ?? 0)}</span></div>
                  <div className="flex items-center justify-between"><span className="text-[var(--muted)]">Egresos</span><span>-{formatCurrency(closureExpenseTotal)}</span></div>
                  <div className="flex items-center justify-between"><span className="text-[var(--muted)]">Caja al cierre</span><span>{formatCurrency(closureCashAtClose)}</span></div>
                  <div className="flex items-center justify-between font-semibold"><span>Total</span><span>{formatCurrency(closureTotalCash)}</span></div>
                </CardContent>
              </Card>

              <div className="space-y-4">
                <Card className="rounded-3xl border-[var(--border)]">
                  <CardHeader className="pb-2">
                    <CardTitle>Totales por medio de pago</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {Object.entries(PAYMENT_LABELS).map(([method, label]) => (
                      <div key={method} className="flex items-center justify-between">
                        <span className="text-[var(--muted)]">{label}</span>
                        <span>{formatCurrency(closureDetail.data?.paymentTotals?.[method as keyof typeof PAYMENT_LABELS] ?? 0)}</span>
                      </div>
                    ))}
                  </CardContent>
                </Card>

                <Card className="rounded-3xl border-[var(--border)]">
                  <CardHeader className="pb-2">
                    <CardTitle>Previsualización</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="h-[360px] overflow-hidden rounded-xl border border-[var(--border)]">
                      {closurePreviewUrl ? (
                        <iframe ref={closureIframeRef} title="Previsualización cierre" src={closurePreviewUrl} className="h-full w-full border-0" />
                      ) : (
                        <div className="p-4 text-sm text-[var(--muted)]">Generando previsualización...</div>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        onClick={() => {
                          try {
                            closureIframeRef.current?.contentWindow?.focus();
                            closureIframeRef.current?.contentWindow?.print();
                          } catch {
                            if (closurePreviewUrl) {
                              window.open(closurePreviewUrl, "_blank", "noopener,noreferrer");
                            }
                          }
                        }}
                        disabled={!closurePreviewUrl}
                        className="flex-1"
                      >
                        Imprimir
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          if (closureDetail.data) {
                            downloadCashRegisterClosureReceiptPdf(closureDetail.data);
                          }
                        }}
                        disabled={!closureDetail.data}
                        className="flex-1"
                      >
                        Descargar
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {selectedSaleId ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="flex h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-[var(--border)] bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
              <div>
                <p className="text-sm font-semibold text-[var(--foreground)]">Detalle de venta y ticket</p>
                <p className="text-xs text-[var(--muted)]">{saleDetail.data ? `Venta ${saleDetail.data.id.slice(-8).toUpperCase()}` : "Cargando..."}</p>
              </div>
              <div className="flex items-center gap-2">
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
              <div className="p-4">
                <Skeleton className="h-[80vh]" />
              </div>
            ) : null}

            {!saleDetail.isLoading && salePreviewSrc ? (
              <iframe ref={receiptIframeRef} title="Vista previa de ticket" src={salePreviewSrc} className="h-full w-full border-0" />
            ) : null}

            {!saleDetail.isLoading && !salePreviewSrc ? (
              <div className="p-6 text-sm text-[var(--muted)]">No se pudo generar la vista previa del ticket para esta venta.</div>
            ) : null}
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
