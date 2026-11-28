import { ArrowDownLeft, ArrowUpRight } from "lucide-react";

import { CashMetricInfo } from "@/components/cash-register/cash-metric-info";
import { Card } from "@/components/ui/card";
import type { CashRegisterRangeSummary, CashRegisterSessionSummary } from "@/lib/api/types";
import { CASH_REGISTER_PAYMENT_LABELS } from "@/lib/cash-register-detail";
import { cn, formatCurrency } from "@/lib/utils";

type PaymentRow = { id: string; label: string; amount: number };
type CashSummary = CashRegisterRangeSummary | CashRegisterSessionSummary;

const paymentMethods = Object.keys(CASH_REGISTER_PAYMENT_LABELS) as (keyof typeof CASH_REGISTER_PAYMENT_LABELS)[];

function MetricLabel({ label, explanation, className }: { label: string; explanation: string; className: string }) {
  return (
    <dt className={`flex items-center gap-1 ${className}`}>
      <span>{label}</span>
      <CashMetricInfo label={label} explanation={explanation} />
    </dt>
  );
}

function PaymentBreakdown({ expense = false, rows, total }: {
  expense?: boolean;
  rows: PaymentRow[];
  total: number;
}) {
  const Icon = expense ? ArrowUpRight : ArrowDownLeft;
  const accent = expense ? "bg-[#fff0ea] text-[#943d25]" : "bg-[#e6f4ed] text-[#245d47]";

  return (
    <Card className="flex flex-col overflow-hidden bg-white">
      <header className="flex items-center gap-3 px-4 pt-4 sm:px-5 sm:pt-5">
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${accent}`}>
          <Icon aria-hidden="true" className="h-5 w-5" />
        </span>
        <h3 className="text-base font-semibold">{expense ? "Egresos" : "Ingresos"} por medio de pago</h3>
      </header>
      <dl className="mt-2 flex flex-1 flex-col px-4 sm:px-5">
        {rows.map(({ id, label, amount }) => (
          <div key={id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 border-b border-[var(--border)] py-2.5 text-sm">
            <dt className="text-[var(--muted)]">{label}</dt>
            <dd className="text-right font-semibold tabular-nums">{formatCurrency(amount)}</dd>
          </div>
        ))}
        <div className={`-mx-4 mt-auto grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 sm:-mx-5 sm:px-5 ${accent}`}>
          <MetricLabel
            label={expense ? "Total de egresos" : "Total de ingresos"}
            explanation={expense
              ? "Suma de todos los egresos registrados en Milan para el ciclo o período que estás viendo."
              : "Suma de los cobros registrados por todos los medios de pago."}
            className="text-sm font-semibold"
          />
          <dd className="text-right text-lg font-bold tabular-nums">{formatCurrency(total)}</dd>
        </div>
      </dl>
    </Card>
  );
}

export function CashRegisterSummary({ summary, period }: { summary: CashSummary; period: string }) {
  const archive = "historicalCash" in summary ? summary.historicalCash : undefined;
  const openingCash = "openingCash" in summary ? summary.openingCash : null;
  const salesCount = summary.salesCount + (archive?.salesCount ?? 0);
  const incomeRows: PaymentRow[] = paymentMethods.map(method => ({
    id: method,
    label: CASH_REGISTER_PAYMENT_LABELS[method],
    amount: (summary.paymentTotals?.[method] ?? 0) +
      (method === "cash" ? archive?.payments.find(row => row.code === "EFE")?.amount ?? 0 : 0),
  }));
  for (const payment of archive?.payments ?? []) {
    if (payment.code !== "EFE") {
      incomeRows.push({ id: `dsi-${payment.code}`, label: payment.label, amount: payment.amount });
    }
  }
  const expenseRows = paymentMethods.map(method => ({
    id: method,
    label: CASH_REGISTER_PAYMENT_LABELS[method],
    amount: summary.supplierPaymentTotals?.[method] ?? 0,
  }));
  const incomeTotal = incomeRows.reduce((total, row) => total + row.amount, 0);
  const expenseTotal = expenseRows.reduce((total, row) => total + row.amount, 0);
  const balance = Math.round(((openingCash ?? 0) + incomeTotal - expenseTotal) * 100) / 100;

  return (
    <section aria-labelledby="cash-summary-title" className="space-y-3">
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-1">
        <h2 id="cash-summary-title" className="text-lg font-semibold">Resumen de caja</h2>
        <p className="text-sm text-[var(--muted)]">{period}</p>
      </header>
      <Card className="border-[#25483b] bg-[#25483b] px-4 py-4 text-white sm:px-5">
        <dl className={cn(
          "grid grid-cols-2 items-start gap-4 md:items-center",
          openingCash === null
            ? "md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]"
            : "md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,0.8fr)]",
        )}>
          <div className="col-span-2 md:col-span-1">
            <MetricLabel
              label={openingCash === null ? "Saldo del período" : "Total de caja"}
              explanation={openingCash === null
                ? "Resultado de restar los egresos a los ingresos cobrados en el período."
                : "Efectivo inicial más los cobros por todos los medios de pago, menos los egresos del turno."}
              className="text-sm font-semibold"
            />
            <dd className="my-0.5 text-3xl font-bold tabular-nums">{formatCurrency(balance)}</dd>
            <dd className="text-sm text-[#e0eee8]">{openingCash === null ? "Ingresos − egresos" : "Caja inicial + ingresos − egresos"}</dd>
          </div>
          {openingCash !== null && (
            <div className="border-t border-white/25 pt-3 md:border-l md:border-t-0 md:pl-5 md:pt-0">
              <MetricLabel label="Caja inicial" explanation="Importe registrado al abrir este turno de caja." className="text-sm text-[#e0eee8]" />
              <dd className="text-xl font-semibold tabular-nums">{formatCurrency(openingCash)}</dd>
            </div>
          )}
          <div className={cn("border-t border-white/25 pt-3 md:border-l md:border-t-0 md:pl-5 md:pt-0",
            openingCash === null && "col-span-2 md:col-span-1")}>
            <MetricLabel label="Ventas totales" explanation="Cantidad de ventas registradas en el ciclo o período. Cada venta se cuenta una vez, aunque tenga varios pagos." className="text-sm text-[#e0eee8]" />
            <dd className="text-xl font-semibold tabular-nums">{salesCount.toLocaleString("es-AR")}</dd>
          </div>
        </dl>
      </Card>
      <div className="grid gap-3 md:grid-cols-2">
        <PaymentBreakdown rows={incomeRows} total={incomeTotal} />
        <PaymentBreakdown expense rows={expenseRows} total={expenseTotal} />
      </div>
      {archive && (archive.salesCount || archive.openingTotal || archive.payments.length) ? (
        <p className="px-1 text-xs text-[var(--muted)]">El período incluye datos históricos de DSI. Los egresos corresponden a los registrados en Milan.</p>
      ) : null}
    </section>
  );
}
