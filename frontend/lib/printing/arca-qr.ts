"use client";

import QRCode from "qrcode";

import type { FiscalInvoiceData } from "@/lib/api";

export const ARCA_QR_IMAGE_SCALE = 4;

type BuildArcaQrInput = {
  businessCuil: string | null;
  createdAt: string;
  fiscalInvoice: FiscalInvoiceData | null;
};

function normalizeCuit(value: string | null) {
  const digits = String(value ?? "").replace(/\D/g, "");
  return /^\d{11}$/.test(digits) ? Number(digits) : null;
}

function toBase64(value: string) {
  const bytes = new TextEncoder().encode(value);
  let binary = "";

  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });

  return window.btoa(binary);
}

export function buildArcaQrUrl(input: BuildArcaQrInput) {
  const fiscalInvoice = input.fiscalInvoice;
  const cuit = fiscalInvoice?.issuerCuit ?? normalizeCuit(input.businessCuil);

  if (!cuit || !fiscalInvoice) {
    return null;
  }

  const payload = {
    ver: 1,
    fecha: fiscalInvoice.fiscalDate ?? input.createdAt.slice(0, 10),
    cuit,
    ptoVta: fiscalInvoice.pointOfSale,
    tipoCmp: fiscalInvoice.voucherType,
    nroCmp: fiscalInvoice.voucherNumber,
    importe: Number(fiscalInvoice.total.toFixed(2)),
    moneda: fiscalInvoice.currency,
    ctz: 1,
    tipoDocRec: fiscalInvoice.documentType,
    nroDocRec: fiscalInvoice.documentNumber,
    tipoCodAut: "E",
    codAut: Number(fiscalInvoice.cae),
  };

  return `https://www.arca.gob.ar/fe/qr/?p=${toBase64(JSON.stringify(payload))}`;
}

export async function buildArcaQrDataUrl(input: BuildArcaQrInput) {
  const qrUrl = buildArcaQrUrl(input);

  if (!qrUrl) {
    return null;
  }

  return QRCode.toDataURL(qrUrl, {
    errorCorrectionLevel: "M",
    margin: 4,
    scale: ARCA_QR_IMAGE_SCALE,
  });
}
