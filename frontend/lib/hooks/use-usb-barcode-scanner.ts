"use client";

import { useEffect, useRef } from "react";

type UseUsbBarcodeScannerOptions = {
  resetKey?: number;
  enabled?: boolean;
  minLength?: number;
  maxInterCharDelayMs?: number;
  onScan: (barcode: string) => void;
};

function isEditingField(event: KeyboardEvent) {
  return event.composedPath().some((target) => {
    if (!(target instanceof HTMLElement)) return false;
    if (target.matches('input[readonly][data-barcode-scanner="true"]'))
      return false;
    return (
      target.isContentEditable ||
      Boolean(
        target.closest(
          'input, textarea, select, [role="textbox"], [role="combobox"], [role="spinbutton"]',
        ),
      )
    );
  });
}

export function listenForUsbBarcodeScanner({
  minLength = 4,
  maxInterCharDelayMs = 80,
  onScan,
}: Omit<UseUsbBarcodeScannerOptions, "enabled">) {
  let buffer = "";
  let sequenceStart = 0;
  let lastCharAt = 0;
  let resetTimer: number | undefined;

  const resetBuffer = () => {
    buffer = "";
    sequenceStart = 0;
    lastCharAt = 0;
    window.clearTimeout(resetTimer);
    resetTimer = undefined;
  };

  const handleKeydown = (event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.repeat ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      (event.shiftKey && (event.key === "Tab" || event.key === "Enter")) ||
      isEditingField(event)
    ) {
      resetBuffer();
      return;
    }

    const now = Date.now();
    if (event.key === "Enter" || event.key === "Tab") {
      const code = buffer;
      const duration = now - sequenceStart;
      const isFastEnough =
        duration <= Math.max(300, code.length * maxInterCharDelayMs * 1.8);
      const isScan = code.length >= minLength && isFastEnough;
      resetBuffer();
      if (isScan) {
        event.preventDefault();
        onScan(code);
      }
      return;
    }

    if (event.key.length !== 1) {
      // Shift is also emitted by scanners when they send uppercase letters.
      if (event.key !== "Shift") resetBuffer();
      return;
    }

    if (!buffer || now - lastCharAt > maxInterCharDelayMs) {
      buffer = event.key;
      sequenceStart = now;
    } else {
      buffer += event.key;
    }
    lastCharAt = now;
    window.clearTimeout(resetTimer);
    resetTimer = window.setTimeout(resetBuffer, 250);
  };

  window.addEventListener("keydown", handleKeydown, { capture: true });
  window.addEventListener("focusin", resetBuffer, { capture: true });
  window.addEventListener("blur", resetBuffer);
  return () => {
    resetBuffer();
    window.removeEventListener("keydown", handleKeydown, { capture: true });
    window.removeEventListener("focusin", resetBuffer, { capture: true });
    window.removeEventListener("blur", resetBuffer);
  };
}

export function useUsbBarcodeScanner({
  resetKey,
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
    if (!enabled) return;
    return listenForUsbBarcodeScanner({
      minLength,
      maxInterCharDelayMs,
      onScan: (code) => onScanRef.current(code),
    });
  }, [enabled, maxInterCharDelayMs, minLength, resetKey]);
}
