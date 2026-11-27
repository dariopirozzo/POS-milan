"use client";

import { ExcelExport } from "@/components/ui/excel-export";
import { excelDate, excelTable } from "@/lib/excel";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowDownLeft,
  ChevronDown,
  Clock3,
  FileText,
  Package,
  ReceiptText,
  WalletCards,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal, ModalPanel } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { apiRequest } from "@/lib/api/client";
import { getSaleDetail, issueSaleFiscalTicket } from "@/lib/api/sales";
import type { Customer, SinglePaymentMethod } from "@/lib/api/types";
import { prepareDeliveryNotePrintWindow, printDeliveryNote } from "@/lib/printing/delivery-note";
import { downloadSaleReceiptPdf, openSaleReceiptPdfPreview, prepareSaleReceiptPrintWindow } from "@/lib/printing/sale-receipt";
import { formatCurrency } from "@/lib/utils";

const methods = {
  cash: "Efectivo",
  transfer: "Transferencia",
  debit_card: "Débito",
  credit_card: "Crédito",
  legacy: "Cobro migrado",
};

type AccountSale = {
  id: string;
  source: "milan" | "dsi";
  sourceId: string;
  total: number;
  paid: number;
  balance: number;
  initialPayment: number;
  ticketNumber: number | null;
  displayNumber: string;
  documentLabel: string | null;
  createdAt: string;
  invoiceType: "consumer_final" | "fiscal_ticket";
  billingStatus: "not_applicable" | "pending" | "billed";
  voucherType: number | null;
  voucherNumber: number | null;
  items: Array<{ name: string; quantity: number; price: number; total: number }>;
  receipts: { reference: string; amount: number; method: SinglePaymentMethod | "legacy"; label?: string; createdAt: string }[];
};

function documentLabel(type: number | null, number: number | null) {
  if (!type || !number) return "Registro interno";
  const letter = type === 1 ? "A" : type === 6 ? "B" : type === 11 ? "C" : type === 51 ? "M" : String(type);
  return `Factura ${letter} ${String(number).padStart(8, "0")}`;
}

function dateLabel(value: string) {
  return new Date(value).toLocaleDateString("es-AR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "America/Argentina/Buenos_Aires",
  });
}

export function CustomerAccount({
  customer,
  onClose,
  onNewSale,
}: {
  customer: Customer;
  onClose: () => void;
  onNewSale: () => void;
}) {
  const client = useQueryClient();
  const fiscalReady = Boolean(customer.documentNumber.trim() && customer.address.trim())
    && (customer.conditionIvaReceptorId !== 1
      || (customer.documentType === 80 && customer.documentNumber.replace(/\D/g, "").length === 11));
  const [filter, setFilter] = useState<"all" | "outstanding" | "paid">("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const dateFormatter = useMemo(() => new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }), []);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [selected, setSelected] = useState<string>();
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<SinglePaymentMethod>("cash");
  const [reference, setReference] = useState("");
  const key = ["customers", "account", customer.id];
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => apiRequest<AccountSale[]>(`/customers/${customer.id}/account`, { signal }),
  });
  const receipt = useMutation({
    mutationFn: (sale: AccountSale) => apiRequest(`/customers/${customer.id}/account-receipts`, {
      method: "POST",
      body: { source: sale.source, sourceId: sale.sourceId, reference, amount: Number(amount), method },
    }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: key }),
        client.invalidateQueries({ queryKey: ["cash-register"] }),
        client.invalidateQueries({ queryKey: ["customers"] }),
      ]);
      setSelected(undefined);
      setAmount("");
      toast.success("Cobro registrado");
    },
    onError: error => toast.error(error.message),
  });
  const invoice = useMutation({
    mutationFn: issueSaleFiscalTicket,
    onSuccess: async sale => {
      await Promise.all([
        client.invalidateQueries({ queryKey: key }),
        client.invalidateQueries({ queryKey: ["sales"] }),
        client.invalidateQueries({ queryKey: ["customers"] }),
      ]);
      if (sale.billingStatus === "billed") {
        try {
          await downloadSaleReceiptPdf(sale);
        } catch {
          toast.warning("Factura autorizada. Podés descargarla desde Historial de ventas.");
        }
        toast.success(`Venta #${sale.ticketNumber ?? sale.id.slice(-6)} facturada`);
      } else {
        toast.warning(sale.billingError ?? "La factura quedó pendiente de ARCA");
      }
    },
    onError: error => toast.error(error.message),
  });

  const sales = useMemo(() => query.data ?? [], [query.data]);
  const dateFilteredSales = useMemo(() => sales.filter(sale => {
    const date = dateFormatter.format(new Date(sale.createdAt));
    return (!dateFrom || date >= dateFrom) && (!dateTo || date <= dateTo);
  }), [dateFormatter, dateFrom, dateTo, sales]);
  const metrics = useMemo(() => {
    const total = dateFilteredSales.reduce((sum, sale) => sum + sale.total, 0);
    const paid = dateFilteredSales.reduce((sum, sale) => sum + sale.paid, 0);
    const balance = dateFilteredSales.reduce((sum, sale) => sum + sale.balance, 0);
    return {
      total,
      paid,
      balance,
      outstanding: dateFilteredSales.filter(sale => sale.balance > 0).length,
    };
  }, [dateFilteredSales]);
  const visibleSales = dateFilteredSales.filter(sale =>
    filter === "all" || (filter === "outstanding" ? sale.balance > 0 : sale.balance === 0),
  );
  const hasDateFilter = Boolean(dateFrom || dateTo);

  const startReceipt = (sale: AccountSale) => {
    setExpanded(sale.id);
    setSelected(sale.id);
    setAmount(sale.balance.toFixed(2));
    setMethod("cash");
    setReference(crypto.randomUUID());
  };
  const printRemittance = async (saleId: string) => {
    const printWindow = prepareDeliveryNotePrintWindow();
    try {
      await printDeliveryNote(await getSaleDetail(saleId), { printWindow });
    } catch {
      printWindow?.close();
      toast.error("No se pudo generar el remito");
    }
  };
  const printInvoice = async (saleId: string) => {
    const printWindow = prepareSaleReceiptPrintWindow();
    try {
      const sale = await getSaleDetail(saleId);
      const printed = await openSaleReceiptPdfPreview(sale, { printWindow });
      if (!printed) await downloadSaleReceiptPdf(sale);
    } catch {
      printWindow?.close();
      toast.error("No se pudo imprimir la factura");
    }
  };

  return (
    <Modal label="Cuenta del cliente" onClose={onClose}>
      <ModalPanel className="max-w-6xl overflow-y-auto">
        <header className="border-b bg-[linear-gradient(135deg,var(--coffee-soft),white_58%,var(--eucalyptus-soft))] px-4 py-5 sm:px-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="break-words text-2xl font-bold text-[var(--foreground)]">{customer.name}</h2>
                {customer.inactive ? <Badge variant="secondary">Baja</Badge> : <Badge variant="success">Activo</Badge>}
              </div>
              <p className="mt-2 text-sm text-[var(--muted)]">
                {[customer.phone, customer.email, customer.documentNumber ? `${customer.documentNumber}` : null]
                  .filter(Boolean)
                  .join(" · ") || "Sin datos de contacto"}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={onNewSale} disabled={Boolean(customer.inactive)}>
                <ReceiptText className="h-4 w-4" />
                Nueva venta
              </Button>
              <Button variant="ghost" size="icon" onClick={onClose} aria-label="Cerrar cuenta">
                <X className="h-5 w-5" />
              </Button>
            </div>
          </div>
        </header>

        <div className="space-y-5 p-4 sm:p-6">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border bg-white p-4 shadow-[var(--shadow-sm)]">
              <div className="flex items-center gap-2 text-sm text-[var(--muted)]"><WalletCards className="h-4 w-4" />Saldo pendiente</div>
              <p className={`mt-2 text-2xl font-bold ${metrics.balance > 0 ? "text-[var(--danger)]" : "text-[var(--success)]"}`}>
                {formatCurrency(metrics.balance)}
              </p>
              <p className="mt-1 text-xs text-[var(--muted)]">{metrics.outstanding} {metrics.outstanding === 1 ? "venta abierta" : "ventas abiertas"}</p>
            </div>
            <div className="rounded-2xl border bg-white p-4">
              <div className="flex items-center gap-2 text-sm text-[var(--muted)]"><ReceiptText className="h-4 w-4" />Total vendido</div>
              <p className="mt-2 text-2xl font-bold">{formatCurrency(metrics.total)}</p>
              <p className="mt-1 text-xs text-[var(--muted)]">{dateFilteredSales.length} ventas {hasDateFilter ? "en el período" : "registradas"}</p>
            </div>
            <div className="rounded-2xl border bg-white p-4">
              <div className="flex items-center gap-2 text-sm text-[var(--muted)]"><ArrowDownLeft className="h-4 w-4" />Cobrado</div>
              <p className="mt-2 text-2xl font-bold text-[var(--success)]">{formatCurrency(metrics.paid)}</p>
              <p className="mt-1 text-xs text-[var(--muted)]">Anticipos y cobros posteriores</p>
            </div>
            <div className="rounded-2xl border bg-white p-4">
              <div className="flex items-center gap-2 text-sm text-[var(--muted)]"><Clock3 className="h-4 w-4" />Última compra</div>
              <p className="mt-2 text-xl font-bold">{dateFilteredSales[0] ? dateLabel(dateFilteredSales[0].createdAt) : "Sin compras"}</p>
              <p className="mt-1 text-xs text-[var(--muted)]">Movimientos registrados en Milan</p>
            </div>
          </div>

          <div className="flex flex-col gap-3 border-b sm:flex-row sm:items-center sm:justify-between">
            <h3 className="border-b-2 border-[var(--primary)] px-3 py-3 text-sm font-semibold">Estado de cuenta Milan</h3>
            <ExcelExport
              options={{
                fileName: `cuenta-${customer.name.toLowerCase().replace(/\s+/g, "-")}`,
                disabled: query.isPending || query.isError,
                sheets: () => [
                  excelTable("Cuenta Milan", dateFilteredSales, [
                    ["Venta", sale => sale.displayNumber],
                    ["Fecha", sale => excelDate(sale.createdAt)],
                    ["Total", sale => sale.total],
                    ["Comprobante", sale => sale.documentLabel ?? documentLabel(sale.voucherType, sale.voucherNumber)],
                    ["Cobrado", sale => sale.paid],
                    ["Saldo", sale => sale.balance],
                  ]),
                  excelTable("Cobros", dateFilteredSales.flatMap(sale => sale.receipts.map(receipt => ({ ...receipt, sale: sale.ticketNumber ?? sale.id }))), [
                    ["Venta", receipt => String(receipt.sale)],
                    ["Fecha", receipt => excelDate(receipt.createdAt)],
                    ["Medio", receipt => methods[receipt.method]],
                    ["Importe", receipt => receipt.amount],
                  ]),
                ],
              }}
            />
          </div>

          <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-semibold">Ventas y cobros</h3>
                  <p className="text-sm text-[var(--muted)]">Abrí una venta para ver productos, cobros y comprobante.</p>
                </div>
                <div className="flex flex-wrap items-end gap-2 rounded-xl border bg-white p-2">
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-[var(--muted)]" htmlFor="customer-account-from">Desde</label>
                    <Input
                      id="customer-account-from"
                      className="h-9 w-36"
                      type="date"
                      value={dateFrom}
                      max={dateTo || undefined}
                      onChange={event => setDateFrom(event.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-[var(--muted)]" htmlFor="customer-account-to">Hasta</label>
                    <Input
                      id="customer-account-to"
                      className="h-9 w-36"
                      type="date"
                      value={dateTo}
                      min={dateFrom || undefined}
                      onChange={event => setDateTo(event.target.value)}
                    />
                  </div>
                  {hasDateFilter && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => { setDateFrom(""); setDateTo(""); }}
                    >
                      Limpiar fechas
                    </Button>
                  )}
                </div>
                <div className="flex rounded-xl border bg-[var(--background)] p-1">
                  {([
                    ["all", "Todas"],
                    ["outstanding", `Pendientes (${metrics.outstanding})`],
                    ["paid", "Pagadas"],
                  ] as const).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      className={`rounded-lg px-3 py-2 text-xs font-semibold ${filter === value ? "bg-white shadow-sm" : "text-[var(--muted)]"}`}
                      onClick={() => setFilter(value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {query.isPending && <p className="rounded-xl border p-6 text-center text-sm text-[var(--muted)]">Cargando cuenta…</p>}
              {query.isError && (
                <div className="rounded-xl border border-[rgba(163,59,54,0.25)] bg-[rgba(212,61,51,0.06)] p-4 text-sm">
                  No se pudo consultar la cuenta. <button className="font-semibold underline" onClick={() => query.refetch()}>Reintentar</button>
                </div>
              )}
              {!query.isPending && !visibleSales.length && (
                <div className="rounded-2xl border border-dashed p-10 text-center">
                  <p className="font-semibold">
                    {hasDateFilter ? "No hay ventas en el período seleccionado." : filter === "all" ? "Este cliente todavía no tiene ventas en Milan." : "No hay ventas para este filtro."}
                  </p>
                  <p className="mt-2 text-sm text-[var(--muted)]">Ajustá las fechas o los filtros para volver a consultar la cuenta.</p>
                </div>
              )}

              <div className="space-y-3">
                {visibleSales.map(sale => {
                  const isExpanded = expanded === sale.id;
                  const status = sale.balance === 0 ? "Pagada" : sale.paid > 0 ? "Pago parcial" : "Pendiente";
                  return (
                    <article key={sale.id} className="overflow-hidden rounded-2xl border bg-white">
                      <button
                        type="button"
                        className="grid w-full gap-3 p-4 text-left sm:grid-cols-[minmax(0,1.4fr)_auto_auto] sm:items-center"
                        onClick={() => setExpanded(isExpanded ? null : sale.id)}
                        aria-expanded={isExpanded}
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold">{sale.source === "dsi" ? "Comprobante" : "Venta"} #{sale.displayNumber}</span>
                            <Badge variant={sale.balance > 0 ? "warning" : "success"}>{status}</Badge>
                            {sale.source === "dsi" && <Badge variant="outline">Migrada</Badge>}
                            {sale.billingStatus === "pending" && <Badge variant="destructive"><AlertCircle className="mr-1 h-3 w-3" />Factura pendiente</Badge>}
                          </div>
                          <p className="mt-1 text-sm text-[var(--muted)]">{dateLabel(sale.createdAt)} · {sale.documentLabel ?? documentLabel(sale.voucherType, sale.voucherNumber)}</p>
                        </div>
                        <div className="text-left sm:text-right">
                          <p className="text-xs text-[var(--muted)]">Total</p>
                          <p className="font-semibold tabular-nums">{formatCurrency(sale.total)}</p>
                        </div>
                        <div className="flex items-center justify-between gap-3 sm:justify-end">
                          <div className="text-right">
                            <p className="text-xs text-[var(--muted)]">Saldo</p>
                            <Badge variant={sale.balance > 0 ? "destructive" : "success"} className="tabular-nums">
                              {formatCurrency(sale.balance)}
                            </Badge>
                          </div>
                          <ChevronDown className={`h-4 w-4 transition-transform ${isExpanded ? "rotate-180" : ""}`} />
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="border-t bg-[var(--background)] p-4 sm:p-5">
                          <div className="grid gap-5 lg:grid-cols-2">
                            <div className="rounded-xl border bg-white p-4">
                              <h4 className="flex items-center gap-2 font-semibold"><Package className="h-4 w-4" />Productos</h4>
                              <div className="mt-3 space-y-2">
                                {sale.items.map((item, index) => (
                                  <div key={`${sale.id}-${index}`} className="flex items-start justify-between gap-3 text-sm">
                                    <div className="min-w-0">
                                      <p className="font-medium">{item.name}</p>
                                      <p className="text-xs text-[var(--muted)]">{item.quantity} × {formatCurrency(item.price)}</p>
                                    </div>
                                    <span className="font-semibold tabular-nums">{formatCurrency(item.total)}</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                            <div className="rounded-xl border bg-white p-4">
                              <h4 className="flex items-center gap-2 font-semibold"><WalletCards className="h-4 w-4" />Cobros</h4>
                              <div className="mt-3 space-y-2 text-sm">
                                {sale.initialPayment > 0 && (
                                  <div className="flex items-center justify-between gap-3">
                                    <span>{dateLabel(sale.createdAt)} · Pago inicial</span>
                                    <span className="font-semibold">{formatCurrency(sale.initialPayment)}</span>
                                  </div>
                                )}
                                {sale.receipts.map(payment => (
                                  <div key={payment.reference} className="flex items-center justify-between gap-3">
                                    <span>{dateLabel(payment.createdAt)} · {payment.label ?? methods[payment.method]}</span>
                                    <span className="font-semibold">{formatCurrency(payment.amount)}</span>
                                  </div>
                                ))}
                                {!sale.initialPayment && !sale.receipts.length && <p className="text-[var(--muted)]">Sin cobros registrados.</p>}
                                <div className="mt-3 flex justify-between border-t pt-3 font-semibold">
                                  <span>Total cobrado</span><span>{formatCurrency(sale.paid)}</span>
                                </div>
                                <div className="flex justify-between font-bold">
                                  <span>Saldo</span>
                                  <Badge variant={sale.balance > 0 ? "destructive" : "success"} className="tabular-nums">
                                    {formatCurrency(sale.balance)}
                                  </Badge>
                                </div>
                              </div>
                            </div>
                          </div>

                          <div className="mt-4 flex flex-wrap gap-2">
                            {sale.source === "milan" && <Button size="sm" variant="outline" onClick={() => void printRemittance(sale.sourceId)}>
                              <FileText className="h-4 w-4" />Imprimir remito
                            </Button>}
                            {sale.source === "milan" && sale.billingStatus === "billed" && sale.invoiceType === "fiscal_ticket" && (
                              <Button size="sm" variant="outline" onClick={() => void printInvoice(sale.sourceId)}>
                                <ReceiptText className="h-4 w-4" />Imprimir factura
                              </Button>
                            )}
                            {sale.source === "milan" && sale.billingStatus !== "billed" && (
                              <Button size="sm" variant="outline" onClick={() => invoice.mutate(sale.id)} disabled={!fiscalReady || invoice.isPending || receipt.isPending}>
                                {sale.invoiceType === "fiscal_ticket" ? "Reintentar factura" : "Facturar venta"}
                              </Button>
                            )}
                            {sale.balance > 0 && (
                              <Button size="sm" variant="success" onClick={() => startReceipt(sale)} disabled={receipt.isPending || selected === sale.id}>
                                Registrar cobro
                              </Button>
                            )}
                          </div>
                          {sale.invoiceType !== "fiscal_ticket" && !fiscalReady && (
                            <p className="mt-3 text-sm text-[var(--muted)]">Completá documento y domicilio fiscal del cliente para facturar esta venta.</p>
                          )}

                          {selected === sale.id && (
                            <form className="mt-4 grid gap-3 rounded-xl border border-[var(--eucalyptus)] bg-white p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] md:items-end" onSubmit={event => {
                              event.preventDefault();
                              receipt.mutate(sale);
                            }}>
                              <div className="space-y-1">
                                <label className="text-xs font-semibold text-[var(--muted)]" htmlFor={`receipt-amount-${sale.id}`}>Importe a cobrar</label>
                                <Input id={`receipt-amount-${sale.id}`} type="number" value={amount} onChange={event => setAmount(event.target.value)} required min={0.01} max={sale.balance} step={0.01} disabled={receipt.isPending} />
                              </div>
                              <div className="space-y-1">
                                <label className="text-xs font-semibold text-[var(--muted)]" htmlFor={`receipt-method-${sale.id}`}>Medio de cobro</label>
                                <Select id={`receipt-method-${sale.id}`} value={method} onChange={event => setMethod(event.target.value as SinglePaymentMethod)} disabled={receipt.isPending}>
                                  {Object.entries(methods).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                                </Select>
                              </div>
                              <div className="flex gap-2">
                                <Button type="button" variant="ghost" onClick={() => setSelected(undefined)} disabled={receipt.isPending}>Cancelar</Button>
                                <Button type="submit" disabled={receipt.isPending}>Confirmar cobro</Button>
                              </div>
                              <p className="text-xs text-[var(--muted)] md:col-span-3">Saldo después del cobro: {formatCurrency(Math.max(0, sale.balance - (Number(amount) || 0)))}</p>
                            </form>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
          </section>
        </div>
      </ModalPanel>
    </Modal>
  );
}
