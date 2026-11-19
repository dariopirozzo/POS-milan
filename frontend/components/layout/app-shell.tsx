"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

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
  subtitle?: string;
  children: React.ReactNode;
  className?: string;
  headerVariant?: AppHeaderVariant;
  headerBadge?: string;
  headerBadgeTooltip?: string;
};

export function AppShell({
  title,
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
    <div className="min-h-screen overflow-x-hidden">
      <div className="mx-auto min-h-screen w-full max-w-[1760px] lg:grid lg:grid-cols-[264px_minmax(0,1fr)] lg:gap-5 lg:p-5">
        <div className="hidden lg:block">
          <div className="sticky top-5 h-[calc(100vh-2.5rem)]">
            <Sidebar />
          </div>
        </div>

        {mobileSidebarOpen ? (
          <div className="fixed inset-0 z-40 flex bg-[rgba(28,39,39,0.2)] backdrop-blur-[2px] lg:hidden">
            <button className="flex-1" aria-label="Cerrar menú" onClick={() => setMobileSidebarOpen(false)} />
            <div className="h-full w-[min(88vw,360px)] border-l border-[var(--border)] bg-[var(--background)] p-4 shadow-2xl">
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
          <main className={cn("min-w-0 px-4 pb-8 pt-5 md:px-6 lg:px-1 lg:pb-10", className)}>{children}</main>
        </div>
      </div>
    </div>
  );
}
