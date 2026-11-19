"use client";

import { BrowserMultiFormatReader } from "@zxing/browser";

import {
  type BarcodeDetectionResponse,
  type InvoiceOcrResponse,
} from "@/lib/api";

function normalizeSpaces(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function parseMoney(value: string) {
  const normalized = value.replace(/,/g, ".").replace(/[^\d.]/g, "");
  const parsed = Number(normalized);

  return Number.isFinite(parsed) ? parsed : undefined;
}

function parseQuantityFromItems(text: string) {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const items: NonNullable<InvoiceOcrResponse["items"]> = [];

  for (const line of lines) {
    const matched = line.match(/(.+?)\s+(\d+)\s*[xX]\s*([\d.,]+)\s*=\s*([\d.,]+)/);

    if (!matched) {
      continue;
    }

    items.push({
      description: normalizeSpaces(matched[1]),
      quantity: Number(matched[2]),
      unitPrice: parseMoney(matched[3]),
      totalPrice: parseMoney(matched[4]),
    });
  }

  return items;
}

function parseInvoiceFromText(rawText: string): InvoiceOcrResponse {
  const text = rawText || "";

  const supplierMatch = text.match(/(?:supplier|proveedor)\s*[:\-]\s*(.+)/i);
  const invoiceMatch = text.match(/(?:invoice|factura)\s*(?:no|nro|number|#)?\s*[:\-]?\s*([a-z0-9\-]+)/i);
  const dateMatch = text.match(/(?:date|fecha)\s*[:\-]\s*([0-9]{2,4}[\/-][0-9]{1,2}[\/-][0-9]{1,2})/i);
  const subtotalMatch = text.match(/(?:subtotal)\s*[:\-]?\s*([$€]?\s*[\d.,]+)/i);
  const taxMatch = text.match(/(?:tax|iva)\s*[:\-]?\s*([$€]?\s*[\d.,]+)/i);
  const totalMatch = text.match(/(?:total)\s*[:\-]?\s*([$€]?\s*[\d.,]+)/i);

  const itemLines = parseQuantityFromItems(text);

  const detectedBarcodes = (text.match(/\b\d{8,14}\b/g) ?? []).slice(0, 10);

  return {
    supplier: supplierMatch?.[1]?.trim(),
    invoiceNumber: invoiceMatch?.[1]?.trim(),
    date: dateMatch?.[1],
    subtotal: subtotalMatch ? parseMoney(subtotalMatch[1]) : undefined,
    tax: taxMatch ? parseMoney(taxMatch[1]) : undefined,
    total: totalMatch ? parseMoney(totalMatch[1]) : undefined,
    items: itemLines.length ? itemLines : undefined,
    detectedBarcodes,
    rawText: text,
  };
}

export async function detectBarcodeOnDevice(file: File): Promise<BarcodeDetectionResponse> {
  const imageUrl = URL.createObjectURL(file);

  try {
    const image = new Image();
    image.src = imageUrl;

    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("No se pudo cargar la imagen para detectar el código."));
    });

    const reader = new BrowserMultiFormatReader();
    const result = await reader.decodeFromImageElement(image);
    const barcode = result.getText().trim();

    return {
      barcode,
      barcodes: barcode ? [barcode] : [],
    };
  } catch {
    const fromName = file.name.match(/\b\d{8,14}\b/)?.[0];

    return {
      barcode: fromName,
      barcodes: fromName ? [fromName] : [],
    };
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}

export async function extractInvoiceOnDevice(file: File): Promise<InvoiceOcrResponse> {
  const { createWorker } = await import("tesseract.js");

  const worker = await createWorker("eng+spa");

  try {
    const {
      data: { text },
    } = await worker.recognize(file);

    const parsed = parseInvoiceFromText(text);

    if (parsed.detectedBarcodes?.length) {
      return parsed;
    }

    const barcodeResult = await detectBarcodeOnDevice(file);

    return {
      ...parsed,
      detectedBarcodes: barcodeResult.barcodes,
    };
  } finally {
    await worker.terminate();
  }
}
