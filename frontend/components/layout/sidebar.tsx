"use client";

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
  const pathname = usePathname();
  const { setMobileSidebarOpen } = useStore();

  return (
    <aside
      className={cn(
        "flex h-full w-full min-w-0 flex-col rounded-3xl border border-white/80 bg-white/88 p-3 shadow-[var(--shadow-lg)] ring-1 ring-[var(--border)]/70 backdrop-blur-xl",
        mobile && "rounded-none border-0 bg-[var(--background)] shadow-none",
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

      <div className={cn("mb-5 px-3 pt-2", mobile && "pt-1")}>
        <Link href="/dashboard" onClick={() => setMobileSidebarOpen(false)} className="flex justify-center rounded-2xl bg-[var(--primary-soft)] px-5 py-4">
          <MilanWordmark className="h-auto w-32" />
        </Link>
      </div>

      <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--muted)]">Menú principal</p>
      <nav className="flex-1 space-y-1 overflow-y-auto" aria-label="Navegación principal">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileSidebarOpen(false)}
              className={cn(
                "group flex items-center justify-between rounded-xl border px-3 py-2.5 transition-all duration-200",
                isActive
                  ? "border-[var(--border)] bg-[var(--primary-soft)] text-[var(--primary-strong)] shadow-[var(--shadow-sm)]"
                  : "border-transparent bg-transparent text-[var(--secondary)] hover:bg-white/85",
              )}
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors",
                    isActive
                      ? "border-transparent bg-[var(--primary-strong)] text-white shadow-sm"
                      : "border-[var(--border)] bg-white/90 text-[var(--secondary)] group-hover:border-[var(--primary)]/50",
                  )}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <span className="truncate text-sm font-medium">{item.label}</span>
              </div>
              <ChevronRight
                className={cn(
                  "h-4 w-4 transition-transform group-hover:translate-x-0.5",
                  isActive ? "text-[var(--primary-strong)]" : "text-[var(--muted)]",
                )}
              />
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
