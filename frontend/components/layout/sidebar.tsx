"use client";

import { employeePage, useRole } from "@/lib/auth/access";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, X } from "lucide-react";

import { MilanWordmark } from "@/components/layout/milan-wordmark";
import { NAV_ITEMS } from "@/components/layout/nav-items";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useStore } from "@/store/useStore";

type SidebarProps = {
  mobile?: boolean;
};

export function Sidebar({ mobile = false }: SidebarProps) {
  const admin = useRole() === "admin";
  const pathname = usePathname();
  const { setMobileSidebarOpen } = useStore();
  const activeItem = NAV_ITEMS
    .filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0];

  return (
    <aside
      className={cn(
        "flex h-full w-full min-w-0 flex-col rounded-3xl border border-[var(--border)] bg-white p-3 shadow-[var(--shadow-sm)]",
        mobile && "rounded-none border-0 shadow-none",
      )}
    >
      {mobile ? (
        <div className="mb-4 flex justify-end">
          <Button
            variant="outline"
            size="icon"
            onClick={() => setMobileSidebarOpen(false)}
            aria-label="Cerrar navegación"
          >
            <X className="h-5 w-5" />
          </Button>
        </div>
      ) : null}

      <div className={cn("mb-5 border-b border-[var(--border)] px-3 pb-3 pt-2", mobile && "pt-1")}>
        <Link href={admin ? "/dashboard" : "/pos"} onClick={() => setMobileSidebarOpen(false)} className="flex justify-center rounded-xl px-5 py-4 hover:bg-[var(--background)]">
          <MilanWordmark className="h-auto w-32" />
        </Link>
      </div>

      <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--muted)]">Menú principal</p>
      <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain" aria-label="Navegación principal">
        {NAV_ITEMS.filter(item => admin || employeePage(item.href)).map((item) => {
          const Icon = item.icon;
          const isActive = activeItem?.href === item.href;

          return (
            <Link
              key={item.href}
              aria-current={isActive ? "page" : undefined}
              href={item.href}
              onClick={() => setMobileSidebarOpen(false)}
              className={cn(
                "group flex items-center justify-between rounded-xl border px-3 py-2.5 transition-all duration-200",
                isActive
                  ? "border-transparent bg-[var(--primary-strong)] text-white"
                  : "border-transparent bg-transparent text-[var(--secondary)] hover:bg-[var(--background)]",
              )}
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors",
                    isActive
                      ? "border-transparent bg-[var(--cream)] text-[var(--primary-strong)]"
                      : "border-[var(--border)] bg-white text-[var(--secondary)] group-hover:border-[var(--primary)]",
                  )}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <span className="truncate text-sm font-semibold">{item.label}</span>
              </div>
              <ChevronRight
                className={cn(
                  "h-4 w-4 transition-transform group-hover:translate-x-0.5",
                  isActive ? "text-[var(--cream)]" : "text-[var(--muted)]",
                )}
              />
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
