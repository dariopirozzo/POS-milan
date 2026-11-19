"use client";

import { LogOut, Menu } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { NotificationsMenu } from "@/components/layout/notifications-menu";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import type { AuthSession } from "@/lib/api/types";
import { clearStoredAuthSession, getStoredAuthSession, subscribeToAuthSession } from "@/lib/auth/session";
import { useCashRegisterOverview } from "@/lib/hooks/use-cash-register";
import { useOfflineQueueStatus } from "@/lib/hooks/use-offline-sync";
import { cn } from "@/lib/utils";
import { useStore } from "@/store/useStore";

export type AppHeaderVariant =
  | "default"
  | "sale"
  | "products"
  | "customers"
  | "sales"
  | "cash"
  | "settings";

type TopNavbarProps = {
  title: string;
  subtitle?: string;
  variant?: AppHeaderVariant;
  badge?: string;
  badgeTooltip?: string;
};

const HEADER_BACKGROUND = "bg-[image:var(--milan-header)]";

const HEADER_BADGES: Record<Exclude<AppHeaderVariant, "default">, string> = {
  sale: "border-transparent bg-[var(--cream)] text-[var(--primary-strong)]",
  products: "border-transparent bg-[var(--whole-wheat)] text-[var(--primary-strong)]",
  customers: "border-transparent bg-[var(--eucalyptus)] text-[var(--foreground)]",
  sales: "border-transparent bg-[var(--roasted-peach)] text-[var(--foreground)]",
  cash: "border-transparent bg-[var(--eucalyptus)] text-[var(--foreground)]",
  settings: "border-transparent bg-[var(--whole-wheat)] text-[var(--primary-strong)]",
};

export function TopNavbar({ title, subtitle, variant = "default", badge, badgeTooltip }: TopNavbarProps) {
  const { setMobileSidebarOpen } = useStore();
  const [session, setSession] = useState<AuthSession | null>(null);
  const [isOffline, setIsOffline] = useState(false);
  const cashRegisterOverview = useCashRegisterOverview(Boolean(session));
  const offlineQueue = useOfflineQueueStatus();
  const router = useRouter();
  const isSyncingOfflineSales = !isOffline && (offlineQueue.data?.pendingCount ?? 0) > 0;
  const isColorHeader = variant !== "default";

  const completeLogout = () => {
    clearStoredAuthSession();
    router.replace("/login");
  };

  useEffect(() => {
    const syncSession = () => {
      setSession(getStoredAuthSession());
    };

    syncSession();

    return subscribeToAuthSession(syncSession);
  }, []);

  useEffect(() => {
    const syncOnlineStatus = () => {
      setIsOffline(typeof navigator !== "undefined" ? !navigator.onLine : false);
    };

    syncOnlineStatus();
    window.addEventListener("online", syncOnlineStatus);
    window.addEventListener("offline", syncOnlineStatus);

    return () => {
      window.removeEventListener("online", syncOnlineStatus);
      window.removeEventListener("offline", syncOnlineStatus);
    };
  }, []);

  const initials = useMemo(() => {
    if (!session?.user.name) {
      return "AM";
    }

    return session.user.name
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((chunk) => chunk[0]?.toUpperCase())
      .join("");
  }, [session]);

  const handleLogout = () => {
    if (cashRegisterOverview.data?.currentSession) {
      toast.custom(
        (toastId) => (
          <div className="w-[min(92vw,420px)] rounded-[26px] border border-[var(--border)] bg-[rgba(248,251,248,0.98)] p-4 shadow-[0_24px_60px_-34px_rgba(28,39,39,0.46)] backdrop-blur-xl">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[rgba(255,179,0,0.14)] text-[#8A5A00]">
                <LogOut className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[var(--foreground)]">
                  ¿Desea salir sin cerrar la caja?
                </p>
                <p className="mt-1 text-sm leading-6 text-[var(--muted)]">
                  Si sale ahora, la caja continuará abierta.
                </p>
              </div>
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => toast.dismiss(toastId)}
              >
                Cancelar
              </Button>
              <Button
                variant="warning"
                size="sm"
                onClick={() => {
                  toast.dismiss(toastId);
                  completeLogout();
                }}
              >
                Salir
              </Button>
            </div>
          </div>
        ),
        {
          id: "open-cash-logout-warning",
          duration: Infinity,
          closeButton: false,
        },
      );
      return;
    }

    completeLogout();
  };

  return (
    <header className="sticky top-0 z-20 px-4 pt-4 lg:px-1 lg:pt-0">
      <div
        className={cn(
          "relative overflow-visible rounded-3xl p-4 shadow-[var(--shadow-lg)] backdrop-blur-xl md:px-5",
          isColorHeader
            ? cn("border border-white/20 ring-1 ring-white/15", HEADER_BACKGROUND)
            : "border border-white/80 bg-white/88 ring-1 ring-[var(--border)]/70",
        )}
      >
        {isColorHeader ? (
          <>
            <div className="pointer-events-none absolute -right-10 -top-24 h-64 w-64 rounded-full border-[46px] border-white/10" />
            <div className="pointer-events-none absolute bottom-0 left-[48%] h-28 w-28 translate-y-20 rounded-full bg-white/10" />
          </>
        ) : null}

        <div className="relative flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <Button
              variant="outline"
              size="icon"
              className={cn("lg:hidden", isColorHeader && "border-white/30 bg-white/95")}
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Abrir navegación"
            >
              <Menu className="h-5 w-5" />
            </Button>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-3">
                <h1
                  className={cn(
                    "truncate text-2xl font-semibold tracking-tight",
                    isColorHeader ? "text-white" : "text-[var(--foreground)]",
                  )}
                >
                  {title}
                </h1>
                {badge ? (
                  <Tooltip content={badgeTooltip ?? `Indicador de ${title.toLowerCase()}: ${badge}`}>
                    <span className={cn(
                      "inline-flex items-center rounded-full border px-3 py-1 text-xs font-bold shadow-[0_10px_24px_-14px_rgba(38,43,62,0.7)]",
                      isColorHeader ? HEADER_BADGES[variant] : "border-[var(--border)] bg-white text-[var(--secondary)]",
                    )}>
                      {badge}
                    </span>
                  </Tooltip>
                ) : null}
              </div>
              {subtitle ? (
                <p className={cn("mt-1 line-clamp-2 text-sm", isColorHeader ? "text-white/80" : "text-[var(--muted)]")}>
                  {subtitle}
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
            {isSyncingOfflineSales ? (
              <Tooltip content="Hay ventas guardadas localmente que se están enviando al servidor."><span className="inline-flex items-center gap-2 rounded-full border border-[var(--eucalyptus)] bg-[var(--eucalyptus-soft)] px-3 py-1 text-xs font-medium text-[var(--primary-strong)]">
                <span className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
                Sincronizando
              </span></Tooltip>
            ) : null}
            {isOffline ? (
              <Tooltip content="La aplicación no tiene conexión. Las ventas compatibles se guardarán localmente para sincronizarlas después."><span className="inline-flex items-center rounded-full border border-[rgba(255,179,0,0.35)] bg-[rgba(255,179,0,0.12)] px-3 py-1 text-xs font-medium text-[#7A5200]">
                Sin conexión
              </span></Tooltip>
            ) : null}
            <NotificationsMenu />

            {session ? (
              <div className={cn(
                "flex min-w-0 items-center gap-3 rounded-2xl border px-2.5 py-2 shadow-[var(--shadow-sm)]",
                isColorHeader ? "border-white/30 bg-white/95" : "border-[var(--border)] bg-white/85",
              )}>
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-sm font-bold text-[var(--primary-strong)]">
                  {initials}
                </div>
                <div className="hidden min-w-0 sm:block">
                  <p className="truncate text-sm font-semibold text-[var(--foreground)]">{session.user.name}</p>
                  <p className="truncate text-xs text-[var(--muted)]">{session.user.email}</p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className={cn("shrink-0")}
                  onClick={handleLogout}
                >
                  <LogOut className="mr-1.5 h-3.5 w-3.5" />
                  Salir
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </header>
  );
}
