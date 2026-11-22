"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback } from "react";
import { toast } from "sonner";

import { useUsbBarcodeScanner } from "@/lib/hooks/use-usb-barcode-scanner";
import { useStore } from "@/store/useStore";

function normalizeBarcode(value: string) {
  return value.trim().replace(/\s+/g, "");
}

export function GlobalBarcodeScanner() {
  const pathname = usePathname();
  const router = useRouter();
  const queuePendingBarcodeScan = useStore((state) => state.queuePendingBarcodeScan);
  const suppressGlobalScanner = useStore((state) => state.suppressGlobalScanner);

  const handleGlobalScan = useCallback(
    (rawCode: string) => {
      const code = normalizeBarcode(rawCode);

      if (!code) {
        return;
      }

      queuePendingBarcodeScan(code);

      if (pathname !== "/pos") {
        toast.message(`Código detectado: ${code}. Abriendo el punto de venta...`);
        router.push("/pos");
      }
    },
    [pathname, queuePendingBarcodeScan, router],
  );

  useUsbBarcodeScanner({
    enabled: pathname !== "/login" && pathname !== "/products" && !suppressGlobalScanner,
    onScan: handleGlobalScan,
  });

  return null;
}
