"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { ExcelExport } from "@/components/ui/excel-export";
import type { ExcelExportOptions } from "@/lib/excel";
import { Sidebar } from "@/components/layout/sidebar";
import { TopNavbar, type AppHeaderVariant } from "@/components/layout/top-navbar";
import { LoadingState } from "@/components/ui/spinner";
import {
  clearStoredAuthSession,
  getAuthTokenExpirationMs,
  getStoredAuthSession,
  subscribeToAuthSession,
} from "@/lib/auth/session";
import { useCashRegisterOverview } from "@/lib/hooks/use-cash-register";
import { cn } from "@/lib/utils";
import { useStore } from "@/store/useStore";

type AppShellProps = {
  title: string;
  excelExport?: ExcelExportOptions;
  subtitle?: string;
  children: React.ReactNode;
  className?: string;
  headerVariant?: AppHeaderVariant;
  headerBadge?: string;
  headerBadgeTooltip?: string;
};

export function AppShell({
  title,
  excelExport,
  subtitle,
  children,
  className,
  headerVariant = "default",
  headerBadge,
  headerBadgeTooltip,
}: AppShellProps) {
  const { mobileSidebarOpen, setMobileSidebarOpen } = useStore();
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const cashRegisterOverview = useCashRegisterOverview(isAuthenticated === true);
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    let expirationTimer: number | null = null;

    const syncSession = () => {
      const session = getStoredAuthSession();
      setIsAuthenticated(Boolean(session?.token));

      if (expirationTimer) {
        window.clearTimeout(expirationTimer);
        expirationTimer = null;
      }

      const expiresAt = session?.token ? getAuthTokenExpirationMs(session.token) : null;
      if (expiresAt) {
        expirationTimer = window.setTimeout(() => {
          const currentPath = `${window.location.pathname}${window.location.search}`;
          clearStoredAuthSession();
          window.location.replace(
            `/login?next=${encodeURIComponent(currentPath || "/dashboard")}&reason=session-expired`,
          );
        }, Math.max(0, expiresAt - Date.now()));
      }
    };

    syncSession();

    const unsubscribe = subscribeToAuthSession(syncSession);

    return () => {
      if (expirationTimer) {
        window.clearTimeout(expirationTimer);
      }
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (isAuthenticated === false && pathname !== "/login") {
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    }
  }, [isAuthenticated, pathname, router]);

  useEffect(() => {
    setMobileSidebarOpen(false);
  }, [pathname, setMobileSidebarOpen]);

  useEffect(() => {
    if (typeof window === "undefined" || !isAuthenticated) {
      return;
    }

    const resetScrollPosition = () => {
      window.scrollTo({ top: 0, left: 0, behavior: "auto" });
      document.documentElement.scrollLeft = 0;
      document.body.scrollLeft = 0;
    };

    resetScrollPosition();
    const frame = window.requestAnimationFrame(resetScrollPosition);

    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, [isAuthenticated, pathname]);

  useEffect(() => {
    if (typeof window === "undefined" || !cashRegisterOverview.data?.currentSession) {
      return;
    }

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Modern browsers intentionally ignore custom text here and show a generic message.
      event.returnValue = "";
      return "";
    };

    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [cashRegisterOverview.data?.currentSession]);

  if (isAuthenticated === null) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <LoadingState label="Preparando tu espacio de trabajo..." />
      </div>
    );
  }

  if (!isAuthenticated) {
    return null;
  }

  return (
    <div className="min-h-dvh overflow-x-clip">
      <div className="mx-auto min-h-dvh w-full max-w-[1760px] lg:grid lg:grid-cols-[264px_minmax(0,1fr)] lg:gap-5 lg:p-5">
        <div className="hidden lg:block">
          <div className="sticky top-5 h-[calc(100vh-2.5rem)]">
            <Sidebar />
          </div>
        </div>

        {mobileSidebarOpen ? (
          <div data-mobile-nav className="fixed inset-x-0 top-0 z-40 flex h-dvh bg-black/35 lg:hidden">
            <button className="flex-1" aria-label="Cerrar menú" onClick={() => setMobileSidebarOpen(false)} />
            <div className="h-full w-[min(88vw,360px)] overflow-hidden border-l border-[var(--border)] bg-white p-4 shadow-2xl">
              <Sidebar mobile />
            </div>
          </div>
        ) : null}

        <div className="min-w-0 lg:py-4 lg:pr-4">
          <TopNavbar
            title={title}
            subtitle={subtitle}
            variant={headerVariant}
            badge={headerBadge}
            badgeTooltip={headerBadgeTooltip}
          />
          <main className={cn("min-w-0 px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-5 md:px-6 lg:px-1 lg:pb-10", className)}>
            {excelExport ? <div className="mb-4 flex justify-end"><ExcelExport options={excelExport} /></div> : null}
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
