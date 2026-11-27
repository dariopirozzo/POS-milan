"use client";
import { excelFields, excelTable } from "@/lib/excel";

import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  Boxes,
  ChartNoAxesCombined,
  CircleDollarSign,
  PackageCheck,
  ReceiptText,
  ShoppingCart,
  Sparkles,
  Trophy,
} from "lucide-react";

import { SalesLineChart } from "@/components/charts/sales-line-chart";
import { TopProductsChart } from "@/components/charts/top-products-chart";
import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { LoadingState } from "@/components/ui/spinner";
import { Tooltip } from "@/components/ui/tooltip";
import { useDashboardAnalytics } from "@/lib/hooks/use-dashboard";
import { cn, formatCurrency } from "@/lib/utils";

const quantityFormatter = new Intl.NumberFormat("es-AR");

type MetricCardProps = {
  label: string;
  value: string;
  helper: string;
  icon: React.ElementType;
  tone: "coffee" | "eucalyptus" | "cream" | "peach";
};

const metricTones = {
  coffee: {
    card: "border-[var(--whole-wheat)] bg-[var(--coffee-soft)]",
    icon: "bg-[var(--whole-wheat)] text-[var(--primary-strong)]",
    accent: "bg-[var(--milky-coffee)]",
  },
  eucalyptus: {
    card: "border-[var(--eucalyptus)] bg-[var(--eucalyptus-soft)]",
    icon: "bg-[var(--eucalyptus)] text-[var(--foreground)]",
    accent: "bg-[var(--eucalyptus)]",
  },
  cream: {
    card: "border-[var(--cream)] bg-[var(--cream-soft)]",
    icon: "bg-[var(--cream)] text-[var(--primary-strong)]",
    accent: "bg-[var(--cream)]",
  },
  peach: {
    card: "border-[var(--roasted-peach)] bg-[var(--peach-soft)]",
    icon: "bg-[var(--roasted-peach)] text-[var(--foreground)]",
    accent: "bg-[var(--roasted-peach)]",
  },
} as const;

function MetricCard({ label, value, helper, icon: Icon, tone }: MetricCardProps) {
  const styles = metricTones[tone];
  const valueSize =
    value.length > 18
      ? "text-base"
      : value.length > 15
        ? "text-lg"
        : value.length > 12
          ? "text-xl"
          : "text-2xl";

  return (
    <Card className={cn("relative overflow-hidden border", styles.card)}>
      <span className={cn("absolute inset-x-0 top-0 h-1", styles.accent)} />
      <CardContent className="p-5 sm:p-6">
        <div className="flex min-w-0 items-start justify-between gap-3">
          <p className="min-w-0 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">{label}</p>
          <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl", styles.icon)}>
            <Icon className="h-5 w-5" />
          </span>
        </div>
        <p
          className={cn(
            "mt-3 max-w-full whitespace-nowrap font-bold tracking-tight tabular-nums text-[var(--foreground)]",
            valueSize,
          )}
        >
          {value}
        </p>
        <p className="mt-1 text-xs leading-5 text-[var(--muted)]">{helper}</p>
      </CardContent>
    </Card>
  );
}

export default function DashboardPage() {
  const { data, isLoading, isError } = useDashboardAnalytics();

  return (
    <AppShell
      excelExport={{
        fileName: "panel-general",
        disabled: !data || isLoading || isError,
        sheets: () =>
          data
            ? [
                excelFields("Indicadores", {
                  "Ventas de hoy": data.metrics.todaySales,
                  "Ventas del mes": data.metrics.monthSales,
                  "Productos con stock bajo": data.metrics.lowStockProducts,
                  "Producto más vendido": data.metrics.topSellingProduct,
                  "Ventas de la caja actual": data.metrics.cashPeriodSales,
                  "Operaciones de hoy": data.metrics.salesCountToday,
                  "Unidades vendidas hoy": data.metrics.productsSoldToday,
                  "Ticket promedio": data.metrics.averageTicket,
                }),
                excelTable("Ventas por día", data.salesByDay, [
                  ["Día", (r) => r.day],
                  ["Ventas", (r) => r.amount],
                ]),
                excelTable("Productos más vendidos", data.topProducts, [
                  ["Producto", (r) => r.product],
                  ["Unidades", (r) => r.amount],
                ]),
                excelTable("Márgenes", data.profitMargins, [
                  ["Producto", (r) => r.product],
                  ["Margen (%)", (r) => r.amount],
                ]),
              ]
            : [],
      }}
      title="Panel general"
      subtitle="Una vista clara de lo que está pasando hoy en Milan"
    >
      {isLoading ? (
        <Card><LoadingState label="Actualizando tus indicadores..." /></Card>
      ) : null}

      {!isLoading && data ? (
        <div className="space-y-5">
          <Card className="relative overflow-hidden border-0 bg-[var(--primary-strong)] text-white ring-0">
            <CardContent className="relative p-6 sm:p-8">
              <div className="flex flex-col gap-7 xl:flex-row xl:items-end xl:justify-between">
                <div>
                  <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white/90 backdrop-blur">
                    <Sparkles className="h-4 w-4" />
                    Rendimiento de hoy
                  </div>
                  <p className="mt-5 text-sm font-medium text-white/70">Ventas acumuladas</p>
                  <p className="mt-1 text-4xl font-bold tracking-tight sm:text-5xl">
                    {formatCurrency(data.metrics.todaySales)}
                  </p>
                  <div className="mt-6 flex flex-wrap gap-2">
                    <Tooltip content="Cantidad de operaciones de venta completadas durante el día de hoy."><span className="rounded-full bg-white/12 px-3 py-1.5 text-xs text-white/85">
                      {quantityFormatter.format(data.metrics.salesCountToday)} ventas
                    </span></Tooltip>
                    <Tooltip content="Importe promedio de las ventas completadas hoy: total vendido dividido por cantidad de ventas."><span className="rounded-full bg-white/12 px-3 py-1.5 text-xs text-white/85">
                      Ticket promedio {formatCurrency(data.metrics.averageTicket)}
                    </span></Tooltip>
                    <Tooltip content={data.metrics.hasOpenCashRegister ? "Hay una sesión de caja activa recibiendo las operaciones actuales." : "No hay una sesión de caja abierta en este momento."}><span className="rounded-full bg-white/12 px-3 py-1.5 text-xs text-white/85">
                      Caja {data.metrics.hasOpenCashRegister ? "abierta" : "cerrada"}
                    </span></Tooltip>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button asChild className="bg-[var(--cream)] text-[var(--primary-strong)] hover:bg-[var(--whole-wheat)]">
                    <Link href="/pos">
                      <ShoppingCart className="h-4 w-4" />
                      Nueva venta
                    </Link>
                  </Button>
                  <Button asChild className="border border-white/25 bg-white/10 text-white shadow-none hover:bg-white/20">
                    <Link href="/products">
                      Ver productos
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          <section aria-labelledby="business-summary-title">
            <div className="mb-3 flex items-center gap-2 px-1">
              <ChartNoAxesCombined className="h-5 w-5 text-[var(--primary-strong)]" />
              <h2 id="business-summary-title" className="text-lg font-semibold">
                Resumen del negocio
              </h2>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <MetricCard
                label="Ventas del mes"
                value={formatCurrency(data.metrics.monthSales)}
                helper="Facturación acumulada"
                icon={CircleDollarSign}
                tone="coffee"
              />
              <MetricCard
                label="Periodo de caja"
                value={formatCurrency(data.metrics.cashPeriodSales)}
                helper={data.metrics.hasOpenCashRegister ? "Caja operativa" : "Sin caja abierta"}
                icon={Banknote}
                tone="eucalyptus"
              />
              <MetricCard
                label="Stock bajo"
                value={quantityFormatter.format(data.metrics.lowStockProducts)}
                helper={data.metrics.lowStockProducts === 1 ? "Producto para reponer" : "Productos para reponer"}
                icon={AlertTriangle}
                tone="cream"
              />
              <MetricCard
                label="Unidades vendidas"
                value={quantityFormatter.format(data.metrics.productsSoldToday)}
                helper="Productos vendidos hoy"
                icon={PackageCheck}
                tone="peach"
              />
            </div>
          </section>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,0.85fr)]">
            <Card className="bg-white/92">
              <CardHeader className="flex-row items-start justify-between gap-4 pb-3">
                <div>
                  <CardDescription>Últimos 7 días</CardDescription>
                  <CardTitle className="mt-1">Evolución de ventas</CardTitle>
                </div>
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-strong)]">
                  <ChartNoAxesCombined className="h-5 w-5" />
                </span>
              </CardHeader>
              <CardContent>
                <div className="relative h-64 min-w-0 sm:h-80">
                  <SalesLineChart labels={data.salesByDay.map((entry) => entry.day)} values={data.salesByDay.map((entry) => entry.amount)} />
                </div>
              </CardContent>
            </Card>

            <Card className="bg-white/92">
              <CardHeader className="flex-row items-start justify-between gap-4 pb-3">
                <div>
                  <CardDescription>Ranking por unidades</CardDescription>
                  <CardTitle className="mt-1">Productos destacados</CardTitle>
                </div>
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#fff0c9] text-[#a96c08]">
                  <Trophy className="h-5 w-5" />
                </span>
              </CardHeader>
              <CardContent>
                {data.topProducts.length > 0 ? (
                  <div className="relative h-64 min-w-0 sm:h-80">
                    <TopProductsChart labels={data.topProducts.map((entry) => entry.product)} values={data.topProducts.map((entry) => entry.amount)} />
                  </div>
                ) : (
                  <div className="flex h-80 flex-col items-center justify-center text-center">
                    <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#f2f5f4] text-[var(--muted)]">
                      <Boxes className="h-6 w-6" />
                    </span>
                    <p className="mt-4 text-sm font-semibold">Todavía no hay ventas</p>
                    <p className="mt-1 max-w-52 text-xs leading-5 text-[var(--muted)]">Los productos más vendidos aparecerán acá.</p>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <Card className="border-[#d9e9e5] bg-[linear-gradient(100deg,#f6fbfa,#eef8f6)]">
            <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-4">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white text-[var(--primary-strong)] shadow-[var(--shadow-sm)]">
                  <ReceiptText className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.13em] text-[var(--muted)]">Más vendido</p>
                  <p className="mt-1 font-semibold text-[var(--foreground)] [overflow-wrap:anywhere]">{data.metrics.topSellingProduct}</p>
                </div>
              </div>
              <Button asChild variant="outline" size="sm">
                <Link href="/sales">Ver historial <ArrowRight className="h-4 w-4" /></Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {isError && !data ? (
        <Card className="border-[#f1d6da] bg-[#fff7f8]">
          <CardContent className="flex items-center gap-3 p-6 text-sm text-[var(--danger)]">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            No se pudieron cargar los datos del panel desde la API.
          </CardContent>
        </Card>
      ) : null}
    </AppShell>
  );
}
