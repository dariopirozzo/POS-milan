"use client";

import { useCallback, useEffect, useRef } from "react";
import { toast } from "sonner";

import { useOfflineQueueStatus, useSyncOfflineSales } from "@/lib/hooks/use-offline-sync";

export function OfflineSyncProvider({ children }: { children: React.ReactNode }) {
  const queue = useOfflineQueueStatus();
  const sync = useSyncOfflineSales();
  const onlineToastShownRef = useRef(false);
  const syncingRef = useRef(false);

  const runBackgroundSync = useCallback(
    async (source: "online" | "interval") => {
      const pending = queue.data?.pendingCount ?? 0;
      const online = typeof navigator !== "undefined" ? navigator.onLine : true;

      if (!online || pending <= 0 || syncingRef.current || sync.isPending) {
        return;
      }

      syncingRef.current = true;

      if (source === "online" && !onlineToastShownRef.current) {
        toast.info(`Internet restablecido. Sincronizando ${pending} venta(s) pendiente(s)...`);
        onlineToastShownRef.current = true;
      }

      try {
        const result = await sync.mutateAsync();

        if (result.pushed > 0 && result.failed === 0) {
          toast.success(`Sincronización completa: ${result.pushed} venta(s) actualizada(s).`);
          return;
        }

        if (result.pushed > 0) {
          toast.warning(
            `Se sincronizaron ${result.pushed} venta(s), pero ${result.failed} siguen pendientes.`,
          );
        }
      } catch {
        if (source === "online") {
          toast.error("Falló la sincronización automática. Podés reintentar desde Notificaciones.");
        }
      } finally {
        syncingRef.current = false;
      }
    },
    [queue.data?.pendingCount, sync],
  );

  useEffect(() => {
    const handleOnline = async () => {
      await runBackgroundSync("online");
    };

    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, [runBackgroundSync]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      void runBackgroundSync("interval");
    }, 15 * 60 * 1000);

    return () => window.clearInterval(intervalId);
  }, [runBackgroundSync]);

  return <>{children}</>;
}
