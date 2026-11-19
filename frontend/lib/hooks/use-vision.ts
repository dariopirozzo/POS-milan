"use client";

import { useMutation } from "@tanstack/react-query";

import { extractInvoiceOnDevice } from "@/lib/vision/client-vision";

export function useExtractInvoiceWithVision() {
  return useMutation({
    mutationFn: (file: File) => extractInvoiceOnDevice(file),
  });
}
