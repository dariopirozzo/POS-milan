"use client";

import { GlobalBarcodeScanner } from "@/components/layout/global-barcode-scanner";
import { Toaster } from "@/components/ui/toaster";
import { OfflineSyncProvider } from "@/lib/hooks/offline-sync-provider";
import { ProductCacheWarmupProvider } from "@/lib/hooks/product-cache-warmup-provider";
import { QueryProvider } from "@/lib/hooks/query-provider";
import { LiveUpdatesProvider } from "@/lib/hooks/live-updates-provider";

export function AppProviders({ children }: { children: React.ReactNode }) {
  return (
    <QueryProvider>
      <GlobalBarcodeScanner />
      <ProductCacheWarmupProvider>
        <OfflineSyncProvider>
          <LiveUpdatesProvider>{children}</LiveUpdatesProvider>
        </OfflineSyncProvider>
      </ProductCacheWarmupProvider>
      <div id="app-toasts"><Toaster /></div>
    </QueryProvider>
  );
}
