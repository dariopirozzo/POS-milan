"use client";

import { AccessGate } from "@/components/layout/access-gate";
import { Toaster } from "@/components/ui/toaster";
import { OfflineSyncProvider } from "@/lib/hooks/offline-sync-provider";
import { ProductCacheWarmupProvider } from "@/lib/hooks/product-cache-warmup-provider";
import { QueryProvider } from "@/lib/hooks/query-provider";
import { LiveUpdatesProvider } from "@/lib/hooks/live-updates-provider";

export function AppProviders({ children }: { children: React.ReactNode }) {
  return (
    <QueryProvider>
      <ProductCacheWarmupProvider>
        <OfflineSyncProvider>
          <LiveUpdatesProvider><AccessGate>{children}</AccessGate></LiveUpdatesProvider>
        </OfflineSyncProvider>
      </ProductCacheWarmupProvider>
      <div id="app-toasts"><Toaster /></div>
    </QueryProvider>
  );
}
