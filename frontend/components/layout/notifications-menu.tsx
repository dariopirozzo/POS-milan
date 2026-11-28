"use client";

import Link from "next/link";
import {
  AlertTriangle,
  Bell,
  HandCoins,
  MessageSquareText,
  ReceiptText,
  Settings2,
  ShieldAlert,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { useRetrySaleBilling } from "@/lib/hooks/use-sales";
import { useOfflineQueueStatus, useSyncOfflineSales } from "@/lib/hooks/use-offline-sync";
import { useDismissNotification, useNotifications } from "@/lib/hooks/use-notifications";
import { cn, formatCurrency } from "@/lib/utils";
import type {
  BillingFailureNotification,
  DeveloperMessageNotification,
  LowStockNotification,
  OverduePurchaseOrderNotification,
  SettingsChangeNotification,
  SystemEventNotification,
} from "@/lib/api";

function formatNotificationDate(value: string) {
  return new Intl.DateTimeFormat("es-AR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function sectionCountLabel(count: number, singular: string, plural: string) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function toneClasses(severity: "critical" | "warning" | "info" | "success") {
  switch (severity) {
    case "critical":
      return "border-[rgba(212,61,51,0.18)] bg-[rgba(212,61,51,0.08)] text-[var(--danger)]";
    case "warning":
      return "border-[rgba(255,179,0,0.24)] bg-[rgba(255,179,0,0.12)] text-[#8A5A00]";
    case "success":
      return "border-[var(--eucalyptus)] bg-[var(--eucalyptus-soft)] text-[var(--primary-strong)]";
    default:
      return "border-[var(--eucalyptus)] bg-[var(--eucalyptus-soft)] text-[var(--primary-strong)]";
  }
}

function NotificationSection({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-[var(--foreground)]">{title}</h3>
        <Tooltip content={`Cantidad de notificaciones dentro de la sección ${title}.`}><span className="rounded-full border border-[var(--border)] bg-white px-2.5 py-1 text-[11px] font-semibold text-[var(--muted)]">
          {count}
        </span></Tooltip>
      </div>
      <div className="space-y-2.5">{children}</div>
    </section>
  );
}

function NotificationCard({
  icon,
  severity,
  notificationId,
  title,
  body,
  meta,
  createdAt,
  action,
  onDismiss,
  isDismissing,
}: {
  icon: React.ReactNode;
  severity: "critical" | "warning" | "info" | "success";
  notificationId: string;
  title: string;
  body: string;
  meta?: string | null;
  createdAt: string;
  action?: React.ReactNode;
  onDismiss?: (notificationId: string) => void;
  isDismissing?: boolean;
}) {
  return (
    <article className="rounded-[24px] border border-[var(--border)] bg-white/88 p-4 shadow-[0_18px_38px_-34px_rgba(28,39,39,0.4)]">
      <div className="flex items-start gap-3">
        <div
          className={cn(
            "mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border",
            toneClasses(severity),
          )}
        >
          {icon}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="text-sm font-semibold text-[var(--foreground)]">{title}</p>
            <div className="flex shrink-0 items-center gap-2">
              <span className="text-[11px] font-medium uppercase tracking-[0.16em] text-[var(--muted)]">
                {formatNotificationDate(createdAt)}
              </span>
              {onDismiss ? (
                <button
                  type="button"
                  aria-label="Quitar notificación"
                  className="flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border)] bg-white text-[var(--muted)] transition hover:border-[var(--border-strong)] hover:text-[var(--foreground)] disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={isDismissing}
                  onClick={() => onDismiss(notificationId)}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          </div>
          <p className="mt-1 text-sm leading-6 text-[var(--secondary)]">{body}</p>
          {meta ? <p className="mt-2 text-xs font-medium text-[var(--muted)]">{meta}</p> : null}
          {action ? <div className="mt-3">{action}</div> : null}
        </div>
      </div>
    </article>
  );
}

function DeveloperAction({ item }: { item: DeveloperMessageNotification }) {
  if (!item.actionLabel || !item.actionPath) {
    return null;
  }

  if (item.actionPath.startsWith("http://") || item.actionPath.startsWith("https://")) {
    return (
      <Button asChild size="sm" variant="outline">
        <a href={item.actionPath} target="_blank" rel="noreferrer">
          {item.actionLabel}
        </a>
      </Button>
    );
  }

  return (
    <Button asChild size="sm" variant="outline">
      <Link href={item.actionPath}>{item.actionLabel}</Link>
    </Button>
  );
}

function SystemEventAction({ item }: { item: SystemEventNotification }) {
  if (!item.actionLabel || !item.actionPath) {
    return null;
  }

  return (
    <Button asChild size="sm" variant="outline">
      <Link href={item.actionPath}>{item.actionLabel}</Link>
    </Button>
  );
}

function BillingFailureItem({
  item,
  onRetry,
  isRetrying,
  onDismiss,
  isDismissing,
}: {
  item: BillingFailureNotification;
  onRetry: (saleId: string) => void;
  isRetrying: boolean;
  onDismiss: (notificationId: string) => void;
  isDismissing: boolean;
}) {
  return (
    <NotificationCard
      icon={<ReceiptText className="h-4 w-4" />}
      severity={item.severity}
      notificationId={item.id}
      title={`Venta ${item.saleId.slice(-6).toUpperCase()} pendiente de facturación`}
      body={item.body}
      meta={`${formatCurrency(item.total)} · ${item.invoiceType === "fiscal_ticket" ? "Ticket fiscal" : "Consumidor final"}`}
      createdAt={item.createdAt}
      onDismiss={onDismiss}
      isDismissing={isDismissing}
      action={
        <Button size="sm" variant="outline" disabled={isRetrying} onClick={() => onRetry(item.saleId)}>
          {isRetrying ? "Reintentando..." : "Reintentar"}
        </Button>
      }
    />
  );
}

function LowStockItem({
  item,
  onDismiss,
  isDismissing,
}: {
  item: LowStockNotification;
  onDismiss: (notificationId: string) => void;
  isDismissing: boolean;
}) {
  return (
    <NotificationCard
      icon={<AlertTriangle className="h-4 w-4" />}
      severity={item.severity}
      notificationId={item.id}
      title={item.title}
      body={item.body}
      meta={`Stock actual: ${item.stock} · Mínimo: ${item.minimumStock}`}
      createdAt={item.createdAt}
      onDismiss={onDismiss}
      isDismissing={isDismissing}
    />
  );
}

function OverduePurchaseOrderItem({
  item,
  onDismiss,
  isDismissing,
}: {
  item: OverduePurchaseOrderNotification;
  onDismiss: (notificationId: string) => void;
  isDismissing: boolean;
}) {
  return (
    <NotificationCard
      icon={<HandCoins className="h-4 w-4" />}
      severity={item.severity}
      notificationId={item.id}
      title={item.title}
      body={item.body}
      createdAt={item.createdAt}
      onDismiss={onDismiss}
      isDismissing={isDismissing}
      action={<Button asChild size="sm" variant="outline"><Link href="/purchases">Ver compras</Link></Button>}
    />
  );
}

function SettingsChangeItem({
  item,
  onDismiss,
  isDismissing,
}: {
  item: SettingsChangeNotification;
  onDismiss: (notificationId: string) => void;
  isDismissing: boolean;
}) {
  return (
    <NotificationCard
      icon={<Settings2 className="h-4 w-4" />}
      severity={item.severity}
      notificationId={item.id}
      title={item.title}
      body={item.body}
      createdAt={item.createdAt}
      onDismiss={onDismiss}
      isDismissing={isDismissing}
    />
  );
}

function DeveloperMessageItem({
  item,
  onDismiss,
  isDismissing,
}: {
  item: DeveloperMessageNotification;
  onDismiss: (notificationId: string) => void;
  isDismissing: boolean;
}) {
  return (
    <NotificationCard
      icon={<MessageSquareText className="h-4 w-4" />}
      severity={item.severity}
      notificationId={item.id}
      title={item.title}
      body={item.body}
      meta={`Enviado por ${item.sentBy}`}
      createdAt={item.createdAt}
      onDismiss={onDismiss}
      isDismissing={isDismissing}
      action={<DeveloperAction item={item} />}
    />
  );
}

function SystemEventItem({
  item,
  onDismiss,
  isDismissing,
}: {
  item: SystemEventNotification;
  onDismiss: (notificationId: string) => void;
  isDismissing: boolean;
}) {
  return (
    <NotificationCard
      icon={<HandCoins className="h-4 w-4" />}
      severity={item.severity}
      notificationId={item.id}
      title={item.title}
      body={item.body}
      createdAt={item.createdAt}
      onDismiss={onDismiss}
      isDismissing={isDismissing}
      action={<SystemEventAction item={item} />}
    />
  );
}

export function NotificationsMenu() {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { data, isLoading, isError } = useNotifications();
  const dismissNotification = useDismissNotification();
  const retryBilling = useRetrySaleBilling();
  const offlineQueue = useOfflineQueueStatus();
  const syncOfflineSales = useSyncOfflineSales();
  const hasShownOnlineHintRef = useRef(false);

  useEffect(() => {
    const hasPending = (offlineQueue.data?.pendingCount ?? 0) > 0;
    const isOnline = offlineQueue.data?.online ?? true;

    if (!hasPending || !isOnline || hasShownOnlineHintRef.current) {
      return;
    }

    toast.info("Volvió internet. Tenés ventas offline pendientes para sincronizar.");
    hasShownOnlineHintRef.current = true;
  }, [offlineQueue.data?.online, offlineQueue.data?.pendingCount]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current?.contains(event.target as Node)) {
        return;
      }

      setOpen(false);
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  const summaryLabel = useMemo(() => {
    if (isLoading) {
      return "Actualizando alertas del negocio...";
    }

    if (isError) {
      return "No se pudieron cargar las notificaciones.";
    }

    const total = data?.summary.total ?? 0;

    if (!total) {
      return "No hay alertas nuevas por revisar.";
    }

    const pendingBilling = data?.summary.billingFailures ?? 0;
    const overduePurchaseOrders = data?.summary.overduePurchaseOrders ?? 0;

    if (pendingBilling > 0) {
      const pendingLabel = sectionCountLabel(
        pendingBilling,
        "ticket sin facturar",
        "tickets sin facturar",
      );

      return total === pendingBilling
        ? `Tenés ${pendingLabel}.`
        : `Tenés ${pendingLabel} y ${sectionCountLabel(total, "alerta", "alertas")} en total.`;
    }

    if (overduePurchaseOrders > 0) {
      const pendingLabel = sectionCountLabel(overduePurchaseOrders, "compra sin orden de pago", "compras sin orden de pago");
      return total === overduePurchaseOrders
        ? `Tenés ${pendingLabel}.`
        : `Tenés ${pendingLabel} y ${sectionCountLabel(total, "alerta", "alertas")} en total.`;
    }

    return sectionCountLabel(total, "alerta", "alertas");
  }, [data, isError, isLoading]);

  const total = data?.summary.total ?? 0;
  const pendingBilling = data?.summary.billingFailures ?? 0;
  const hasNotifications = total > 0;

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

  const handleDismissNotification = async (notificationId: string) => {
    try {
      await dismissNotification.mutateAsync(notificationId);
      toast.success("Notificación quitada.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo quitar la notificación.";
      toast.error(message);
    }
  };

  const handleSyncOfflineSales = async () => {
    try {
      const result = await syncOfflineSales.mutateAsync();

      if (result.pushed > 0 && result.failed === 0) {
        toast.success(`Sincronización completa: ${result.pushed} venta(s) enviada(s).`);
        return;
      }

      if (result.pushed > 0) {
        toast.warning(`Se enviaron ${result.pushed} venta(s), pero ${result.failed} siguen pendientes.`);
        return;
      }

      toast.error("No se pudo sincronizar ninguna venta pendiente.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Error al sincronizar ventas offline.";
      toast.error(message);
    }
  };

  return (
    <div ref={containerRef} className="lg:relative">
      <Button
        variant="outline"
        size="icon"
        aria-label="Notificaciones"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="relative"
      >
        <Bell className="h-4 w-4" />
        {total > 0 ? (
          <span title={`${total} notificaciones pendientes`} className="absolute -right-1 -top-1 flex min-h-5 min-w-5 items-center justify-center rounded-full bg-[var(--danger)] px-1 text-[10px] font-semibold text-white">
            {total > 9 ? "9+" : total}
          </span>
        ) : null}
      </Button>

      {open ? (
        <div className="absolute inset-x-2 top-full z-50 mt-2 flex max-h-[min(34rem,55dvh)] flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-white shadow-[var(--shadow-lg)] lg:left-auto lg:right-0 lg:w-[440px]">
          <div className="shrink-0 border-b border-[var(--border)] bg-white p-3 sm:px-5 sm:py-4">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--eucalyptus-soft)] text-[var(--primary-strong)]">
                <ShieldAlert className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--muted)]">
                  Centro de alertas
                </p>
                <h2 className="text-lg font-semibold text-[var(--foreground)]">Notificaciones</h2>
                <p className="text-sm text-[var(--muted)]">
                  {hasNotifications || isLoading || isError ? summaryLabel : "Sin notificaciones."}
                </p>
              </div>
            </div>
          </div>

          <div className="min-h-0 space-y-5 overflow-y-auto overscroll-contain p-3 sm:p-5">
            {isError ? (
              <div className="rounded-[24px] border border-[rgba(212,61,51,0.18)] bg-[rgba(212,61,51,0.08)] px-4 py-3 text-sm text-[var(--danger)]">
                No se pudieron cargar las notificaciones del negocio.
              </div>
            ) : null}

            {pendingBilling > 0 ? (
              <div className="rounded-[24px] border border-[rgba(255,179,0,0.24)] bg-[rgba(255,179,0,0.12)] px-4 py-3 text-sm text-[#8A5A00]">
                Tenés {sectionCountLabel(pendingBilling, "ticket sin facturar", "tickets sin facturar")} pendientes de emisión.
              </div>
            ) : null}

            {(offlineQueue.data?.pendingCount ?? 0) > 0 ? (
              <div className="rounded-[24px] border border-[rgba(255,179,0,0.24)] bg-[rgba(255,179,0,0.12)] px-4 py-3 text-sm text-[#8A5A00]">
                <p>
                  Tenés {offlineQueue.data?.pendingCount} venta(s) guardada(s) localmente pendiente(s) de persistir en base de datos.
                </p>
                <div className="mt-3">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={syncOfflineSales.isPending || !(offlineQueue.data?.online ?? true)}
                    onClick={handleSyncOfflineSales}
                  >
                    {syncOfflineSales.isPending
                      ? "Sincronizando..."
                      : (offlineQueue.data?.online ?? true)
                        ? "Pushear a base de datos"
                        : "Sin internet"}
                  </Button>
                </div>
              </div>
            ) : null}

            {!isLoading && !isError && !hasNotifications ? (
              <div className="rounded-[24px] border border-dashed border-[var(--border)] bg-white/82 px-5 py-8 text-center">
                <p className="text-base font-semibold text-[var(--foreground)]">Sin notificaciones</p>
                <p className="mt-2 text-sm text-[var(--muted)]">
                  Cuando haya novedades del negocio, van a aparecer acá.
                </p>
              </div>
            ) : null}

            {(data?.summary.billingFailures ?? 0) > 0 ? (
              <NotificationSection title="Facturación" count={data?.summary.billingFailures ?? 0}>
                {data?.sections.billingFailures.map((item) => (
                  <BillingFailureItem
                    key={item.id}
                    item={item}
                    onRetry={handleRetryBilling}
                    isRetrying={retryBilling.isPending && retryBilling.variables === item.saleId}
                    onDismiss={handleDismissNotification}
                    isDismissing={
                      dismissNotification.isPending && dismissNotification.variables === item.id
                    }
                  />
                ))}
              </NotificationSection>
            ) : null}

            {(data?.summary.lowStockProducts ?? 0) > 0 ? (
              <NotificationSection title="Stock bajo" count={data?.summary.lowStockProducts ?? 0}>
                {data?.sections.lowStock.map((item) => (
                  <LowStockItem
                    key={item.id}
                    item={item}
                    onDismiss={handleDismissNotification}
                    isDismissing={
                      dismissNotification.isPending && dismissNotification.variables === item.id
                    }
                  />
                ))}
              </NotificationSection>
            ) : null}

            {(data?.summary.overduePurchaseOrders ?? 0) > 0 ? (
              <NotificationSection title="Compras sin orden de pago" count={data?.summary.overduePurchaseOrders ?? 0}>
                {data?.sections.overduePurchaseOrders.map((item) => (
                  <OverduePurchaseOrderItem
                    key={item.id}
                    item={item}
                    onDismiss={handleDismissNotification}
                    isDismissing={dismissNotification.isPending && dismissNotification.variables === item.id}
                  />
                ))}
              </NotificationSection>
            ) : null}

            {(data?.summary.systemEvents ?? 0) > 0 ? (
              <NotificationSection title="Caja" count={data?.summary.systemEvents ?? 0}>
                {data?.sections.systemEvents.map((item) => (
                  <SystemEventItem
                    key={item.id}
                    item={item}
                    onDismiss={handleDismissNotification}
                    isDismissing={
                      dismissNotification.isPending && dismissNotification.variables === item.id
                    }
                  />
                ))}
              </NotificationSection>
            ) : null}

            {(data?.summary.settingsChanges ?? 0) > 0 ? (
              <NotificationSection title="Configuración" count={data?.summary.settingsChanges ?? 0}>
                {data?.sections.settingsChanges.map((item) => (
                  <SettingsChangeItem
                    key={item.id}
                    item={item}
                    onDismiss={handleDismissNotification}
                    isDismissing={
                      dismissNotification.isPending && dismissNotification.variables === item.id
                    }
                  />
                ))}
              </NotificationSection>
            ) : null}

            {(data?.summary.developerMessages ?? 0) > 0 ? (
              <NotificationSection
                title="Mensajes del desarrollador"
                count={data?.summary.developerMessages ?? 0}
              >
                {data?.sections.developerMessages.map((item) => (
                  <DeveloperMessageItem
                    key={item.id}
                    item={item}
                    onDismiss={handleDismissNotification}
                    isDismissing={
                      dismissNotification.isPending && dismissNotification.variables === item.id
                    }
                  />
                ))}
              </NotificationSection>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
