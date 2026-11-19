"use client";

import { useEffect, useRef } from "react";

type UseUsbBarcodeScannerOptions = {
  enabled?: boolean;
  minLength?: number;
  maxInterCharDelayMs?: number;
  onScan: (barcode: string) => void;
};

export function useUsbBarcodeScanner({
  enabled = true,
  minLength = 4,
  maxInterCharDelayMs = 80,
  onScan,
}: UseUsbBarcodeScannerOptions) {
  const onScanRef = useRef(onScan);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    let buffer = "";
    let sequenceStart = 0;
    let lastCharAt = 0;
    let resetTimer: number | undefined;
    let suppressNextChar = false;

    const resetBuffer = () => {
      buffer = "";
      sequenceStart = 0;
      lastCharAt = 0;
      suppressNextChar = false;

      if (resetTimer) {
        window.clearTimeout(resetTimer);
      }
    };

    const scheduleReset = () => {
      if (resetTimer) {
        window.clearTimeout(resetTimer);
      }

      resetTimer = window.setTimeout(() => {
        resetBuffer();
      }, 250);
    };

    const handleKeydown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }

      const now = Date.now();

      if (event.key === "Enter" || event.key === "Tab") {
        if (!buffer) {
          return;
        }

        const duration = now - sequenceStart;
        const isFastEnough = duration <= Math.max(300, buffer.length * maxInterCharDelayMs * 1.8);

        if (buffer.length >= minLength && isFastEnough) {
          event.preventDefault();
          const scannedCode = buffer;
          resetBuffer();
          onScanRef.current(scannedCode);
          return;
        }

        resetBuffer();
        return;
      }

      if (event.key.length !== 1) {
        return;
      }

      if (suppressNextChar) {
        event.preventDefault();
      }

      if (lastCharAt && now - lastCharAt > maxInterCharDelayMs) {
        buffer = event.key;
        sequenceStart = now;
        suppressNextChar = false;
      } else {
        if (!sequenceStart) {
          sequenceStart = now;
        }

        buffer += event.key;

        if (buffer.length >= 2) {
          suppressNextChar = true;
        }
      }

      lastCharAt = now;
      scheduleReset();
    };

    window.addEventListener("keydown", handleKeydown, true);

    return () => {
      if (resetTimer) {
        window.clearTimeout(resetTimer);
      }
      window.removeEventListener("keydown", handleKeydown, true);
    };
  }, [enabled, maxInterCharDelayMs, minLength]);
}
