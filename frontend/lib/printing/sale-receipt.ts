"use client";

import { jsPDF } from "jspdf";

import type { SaleDetail, SaleSummary } from "@/lib/api";
import { buildArcaQrDataUrl } from "@/lib/printing/arca-qr";

const PAYMENT_LABELS = {
  cash: "EFECTIVO",
  transfer: "TRANSFERENCIA",
  credit_card: "TARJETA DE CREDITO",
  debit_card: "TARJETA DE DEBITO",
  mixed: "PAGO MIXTO",
} as const;

const RECEIPT_PAPER_WIDTH_MM = 80;
const RECEIPT_MARGIN_MM = 4;
const RECEIPT_CONTENT_WIDTH_MM = RECEIPT_PAPER_WIDTH_MM - RECEIPT_MARGIN_MM * 2;
const RECEIPT_RIGHT_EDGE_MM = RECEIPT_PAPER_WIDTH_MM - RECEIPT_MARGIN_MM;
const RECEIPT_CENTER_X_MM = RECEIPT_PAPER_WIDTH_MM / 2;
const RECEIPT_QR_SIZE_MM = 30;
const RECEIPT_MANUAL_TEAR_FEED_MM = 28;

type AnySale = SaleSummary | SaleDetail;

type TicketItem = {
  description: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  barcode?: string | null;
};

type TicketCustomer = {
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  documentType?: number | null;
  documentNumber?: string | null;
  conditionIvaReceptorId?: number | null;
  address?: string | null;
};

type TicketPayload = {
  saleId: string;
  businessName: string;
  businessAddress: string;
  businessCuil: string | null;
  taxRate: number;
  ticketNumber: number | null;
  createdAt: string;
  invoiceType: "consumer_final" | "fiscal_ticket";
  paymentMethod: AnySale["paymentMethod"];
  paymentBreakdown: AnySale["paymentBreakdown"];
  initialPayment: number | null;
  subtotal: number;
  discountPercentage: number;
  discountAmount: number;
  total: number;
  billingStatus: AnySale["billingStatus"];
  billingError: string | null;
  fiscalInvoice: AnySale["fiscalInvoice"];
  customer: TicketCustomer | null;
  items: TicketItem[];
};

type ReceiptVariant = TicketPayload["invoiceType"];

type PrintSaleReceiptOptions = {
  printWindow?: Window | null;
};

export type SaleReceiptPreview = {
  fileName: string;
  url: string;
  cleanup?: () => void;
};

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function roundAmount(value: number, decimals = 2) {
  return Number(value.toFixed(decimals));
}

function formatTicketAmount(value: number) {
  return new Intl.NumberFormat("es-AR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(roundAmount(value));
}

function formatTicketDate(value: string, fiscalDate?: string) {
  if (fiscalDate) return fiscalDate.split("-").reverse().join("/");
  return new Intl.DateTimeFormat("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "America/Argentina/Buenos_Aires",
  }).format(new Date(value));
}

function formatTicketTime(value: string) {
  return new Intl.DateTimeFormat("es-AR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone: "America/Argentina/Buenos_Aires",
  }).format(new Date(value));
}

function formatTicketNumber(value: number | null) {
  if (!value || !Number.isFinite(value)) {
    return "S/N";
  }

  return String(Math.trunc(value)).padStart(8, "0");
}

function formatPointOfSale(fiscalInvoice: TicketPayload["fiscalInvoice"]) {
  const pointOfSale = fiscalInvoice?.pointOfSale ?? 1;
  return String(pointOfSale).padStart(5, "0");
}

function formatTicketCode(invoiceType: ReceiptVariant, fiscalInvoice: TicketPayload["fiscalInvoice"]) {
  const code = fiscalInvoice?.voucherType ?? (invoiceType === "fiscal_ticket" ? 11 : 0);
  return String(code).padStart(3, "0");
}

function formatTaxRateLabel(taxRate: number) {
  const normalized = roundAmount(taxRate, 2);
  return Number.isInteger(normalized) ? String(normalized) : String(normalized).replace(/\.?0+$/, "");
}

function customerDocumentTypeLabel(documentType?: number | null) {
  switch (documentType) {
    case 80:
      return "CUIT";
    case 86:
      return "CUIL";
    case 96:
      return "DNI";
    default:
      return "DOC";
  }
}

function buildCustomerHtml(customer: TicketCustomer | null) {
  if (!customer) {
    return "";
  }

  const documentNumber = customer.documentNumber?.trim();
  const address = customer.address?.trim();

  return `
      <div class="line">CLIENTE: ${escapeHtml(customer.name.toUpperCase())}</div>
      ${documentNumber ? `<div class="line">${escapeHtml(customerDocumentTypeLabel(customer.documentType))}: ${escapeHtml(documentNumber)}</div>` : ""}
      ${address ? `<div class="line">DOMICILIO: ${escapeHtml(address.toUpperCase())}</div>` : ""}`;
}

function vatLabel(payload: TicketPayload, fiscalInvoice: TicketPayload["fiscalInvoice"]) {
  if (fiscalInvoice?.voucherType === 6) return "IVA CONTENIDO";
  return fiscalInvoice?.vatAmount !== undefined ? "IVA" : `IVA ${formatTaxRateLabel(payload.taxRate)}%`;
}

function calculateVatAmount(total: number, taxRate: number) {
  if (!Number.isFinite(taxRate) || taxRate <= 0) {
    return 0;
  }

  const netAmount = total / (1 + taxRate / 100);
  return roundAmount(total - netAmount);
}

function invoiceLabel(invoiceType: TicketPayload["invoiceType"], fiscalInvoice: TicketPayload["fiscalInvoice"]) {
  if (fiscalInvoice?.voucherType === 1) {
    return "FACTURA A";
  }

  if (fiscalInvoice?.voucherType === 6) {
    return "FACTURA B";
  }

  if (fiscalInvoice?.voucherType === 51) {
    return fiscalInvoice?.issuerName ? "FACTURA A" : "FACTURA M";
  }

  if (fiscalInvoice?.voucherType === 11) {
    return "FACTURA C";
  }

  return invoiceType === "fiscal_ticket" ? "TICKET FISCAL" : "CONSUMIDOR FINAL";
}

function resolveReceiptVariant(payload: TicketPayload): ReceiptVariant {
  return payload.invoiceType === "fiscal_ticket" && payload.billingStatus === "billed" && payload.fiscalInvoice
    ? "fiscal_ticket"
    : "consumer_final";
}

function resolvePrintableFiscalInvoice(payload: TicketPayload) {
  return resolveReceiptVariant(payload) === "fiscal_ticket" ? payload.fiscalInvoice : null;
}

function shouldShowPendingBillingWarning(payload: TicketPayload) {
  return payload.invoiceType === "fiscal_ticket" && payload.billingStatus !== "billed";
}

function extractTicketPayload(sale: AnySale): TicketPayload {
  const payload = (sale.ticketPayload ?? {}) as Partial<TicketPayload>;
  const detailItems = "items" in sale ? sale.items : [];
  const itemsFromPayload = Array.isArray(payload.items) ? payload.items : [];
  const fallbackItemsSubtotal = detailItems.reduce((sum, item) => sum + item.total, 0);
  const saleSubtotal =
    typeof payload.subtotal === "number"
      ? payload.subtotal
      : typeof sale.subtotal === "number"
        ? sale.subtotal
        : fallbackItemsSubtotal || sale.total;
  const saleDiscountAmount =
    typeof payload.discountAmount === "number"
      ? payload.discountAmount
      : typeof sale.discountAmount === "number"
        ? sale.discountAmount
        : Math.max(0, saleSubtotal - sale.total);

  return {
    saleId: payload.saleId ?? sale.id,
    businessName: payload.businessName ?? "Milan",
    businessAddress: payload.businessAddress ?? "",
    businessCuil: payload.businessCuil ?? null,
    taxRate: typeof payload.taxRate === "number" ? payload.taxRate : 21,
    ticketNumber:
      typeof payload.ticketNumber === "number"
        ? payload.ticketNumber
        : sale.ticketNumber ??
          (payload.fiscalInvoice?.voucherNumber ?? sale.fiscalInvoice?.voucherNumber ?? null),
    createdAt: payload.createdAt ?? sale.createdAt,
    invoiceType: payload.invoiceType ?? sale.invoiceType,
    paymentMethod: payload.paymentMethod ?? sale.paymentMethod,
    paymentBreakdown: payload.paymentBreakdown ?? sale.paymentBreakdown,
    initialPayment: payload.initialPayment ?? sale.initialPayment ?? null,
    subtotal: saleSubtotal,
    discountPercentage:
      typeof payload.discountPercentage === "number"
        ? payload.discountPercentage
        : typeof sale.discountPercentage === "number"
          ? sale.discountPercentage
          : 0,
    discountAmount: saleDiscountAmount,
    total: payload.total ?? sale.total,
    billingStatus: payload.billingStatus ?? sale.billingStatus,
    billingError: payload.billingError ?? sale.billingError,
    fiscalInvoice: payload.fiscalInvoice ?? sale.fiscalInvoice,
    customer: payload.customer ?? sale.customer ?? null,
    items:
      itemsFromPayload.length > 0
        ? itemsFromPayload
        : detailItems.map((item) => ({
            description: item.name,
            quantity: item.quantity,
            unitPrice: item.price,
            lineTotal: item.total,
            barcode: item.barcode ?? null,
          })),
  };
}

export async function buildSaleReceiptHtml(sale: AnySale) {
  const payload = extractTicketPayload(sale);
  const printableInvoiceType = resolveReceiptVariant(payload);
  const printableFiscalInvoice = resolvePrintableFiscalInvoice(payload);
  const qrDataUrl = await buildArcaQrDataUrl({
    businessCuil: payload.businessCuil,
    createdAt: payload.createdAt,
    fiscalInvoice: printableFiscalInvoice,
  });
  const vatAmount = printableFiscalInvoice?.vatAmount ?? calculateVatAmount(payload.total, payload.taxRate);
  const showDiscount = payload.discountAmount > 0;
  const showConsumerLabel =
    printableInvoiceType === "consumer_final" ||
    printableFiscalInvoice?.documentType === 99 ||
    printableFiscalInvoice?.documentNumber === 0;
  const customerHtml = buildCustomerHtml(payload.customer);

  const paymentRows = payload.paymentBreakdown
    .map(
      (entry) => `
        <div class="row">
          <span class="label">${escapeHtml(PAYMENT_LABELS[entry.method])}</span>
          <span class="value">${escapeHtml(formatTicketAmount(entry.amount))}</span>
        </div>`,
    )
    .join("");
  const pendingBalance = payload.initialPayment == null
    ? 0
    : roundAmount(Math.max(0, payload.total - payload.initialPayment));

  const itemRows = payload.items
    .map(
      (item) => `
        <div class="item">
          <div class="row">
            <span class="label strong">${escapeHtml(item.description.toUpperCase())}</span>
            <span class="value strong">${escapeHtml(formatTicketAmount(item.lineTotal))}</span>
          </div>
          <div class="subline">${escapeHtml(`${item.quantity} X ${formatTicketAmount(item.unitPrice)}`)}</div>
          ${item.barcode ? `<div class="subline">COD: ${escapeHtml(item.barcode)}</div>` : ""}
        </div>`,
    )
    .join("");

  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Ticket ${escapeHtml(formatTicketNumber(printableFiscalInvoice?.voucherNumber ?? payload.ticketNumber))}</title>
    <style>
      :root { color-scheme: light; }
      * { box-sizing: border-box; }
      html, body {
        margin: 0;
        padding: 0;
        background: #fff;
        color: #111;
        font-family: "Courier New", Courier, monospace;
      }
      body { text-transform: uppercase; }
      .ticket {
        width: ${RECEIPT_PAPER_WIDTH_MM}mm;
        margin: 0 auto;
        padding: 5mm ${RECEIPT_MARGIN_MM}mm 0;
        font-size: 11px;
        line-height: 1.25;
      }
      .store-name {
        font-size: 20px;
        font-weight: 700;
        letter-spacing: 0.04em;
      }
      .line, .subline {
        margin: 1px 0;
      }
      .separator {
        border-top: 1px solid #111;
        margin: 6px 0;
      }
      .row {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 8px;
        margin: 1px 0;
      }
      .label {
        flex: 1 1 auto;
        min-width: 0;
        white-space: pre-wrap;
      }
      .value {
        flex: 0 0 auto;
        text-align: right;
        white-space: nowrap;
      }
      .strong {
        font-weight: 700;
      }
      .item {
        margin-bottom: 5px;
      }
      .section-title {
        margin: 0 0 4px;
        font-weight: 700;
      }
      .total-row {
        font-size: 18px;
        font-weight: 700;
        margin-top: 3px;
      }
      .center {
        text-align: center;
      }
      .footer-legend {
        margin-top: 6px;
        font-weight: 700;
      }
      .qr-block {
        margin-top: 6px;
        text-align: center;
      }
      .qr-block img {
        width: ${RECEIPT_QR_SIZE_MM}mm;
        height: ${RECEIPT_QR_SIZE_MM}mm;
        display: block;
        margin: 0 auto 6px;
      }
      .warning {
        font-weight: 700;
      }
      .manual-tear-feed {
        height: ${RECEIPT_MANUAL_TEAR_FEED_MM}mm;
      }
      @page {
        size: ${RECEIPT_PAPER_WIDTH_MM}mm auto;
        margin: 0;
      }
      @media print {
        html, body {
          width: ${RECEIPT_PAPER_WIDTH_MM}mm;
        }
        .ticket {
          width: ${RECEIPT_PAPER_WIDTH_MM}mm;
        }
      }
    </style>
  </head>
  <body>
    <main class="ticket">
      <div class="store-name">${escapeHtml(payload.businessName.toUpperCase())}</div>
      ${printableFiscalInvoice?.issuerName ? `<div class="line">${escapeHtml(printableFiscalInvoice.issuerName)}</div>` : ""}
      ${payload.businessAddress ? `<div class="line">${escapeHtml(payload.businessAddress.toUpperCase())}</div>` : ""}
      ${payload.businessCuil ? `<div class="line">CUIT NRO.: ${escapeHtml(payload.businessCuil)}</div>` : ""}
      ${showConsumerLabel ? '<div class="line">A CONSUMIDOR FINAL</div>' : ""}
      ${customerHtml}

      <div class="separator"></div>

      <div class="line">COD. ${escapeHtml(formatTicketCode(printableInvoiceType, printableFiscalInvoice))} - ${escapeHtml(invoiceLabel(printableInvoiceType, printableFiscalInvoice))}</div>
      ${printableFiscalInvoice?.legend ? `<div class="line">${escapeHtml(printableFiscalInvoice.legend)}</div>` : ""}
      <div class="line">P.V. NRO. ${escapeHtml(formatPointOfSale(printableFiscalInvoice))} - NRO. T. ${escapeHtml(formatTicketNumber(printableFiscalInvoice?.voucherNumber ?? payload.ticketNumber))}</div>
      <div class="line">FECHA ${escapeHtml(formatTicketDate(payload.createdAt, printableFiscalInvoice?.fiscalDate))}    HORA ${escapeHtml(formatTicketTime(payload.createdAt))}</div>

      <div class="separator"></div>

      ${itemRows}

      <div class="separator"></div>

      <div class="row">
        <span class="label strong">SUBTOTAL</span>
        <span class="value strong">${escapeHtml(formatTicketAmount(payload.subtotal))}</span>
      </div>
      ${
        showDiscount
          ? `
      <div class="row">
        <span class="label">DESCUENTO ${escapeHtml(formatTicketAmount(payload.discountPercentage))}%</span>
        <span class="value">-${escapeHtml(formatTicketAmount(payload.discountAmount))}</span>
      </div>`
          : ""
      }

      <div class="separator"></div>

      <div class="section-title">RECIBIMOS</div>
      ${paymentRows}

      <div class="separator"></div>

      <div class="row total-row">
        <span class="label">TOTAL</span>
        <span class="value">${escapeHtml(formatTicketAmount(payload.total))}</span>
      </div>
      ${
        pendingBalance > 0
          ? `
      <div class="row">
        <span class="label strong">SALDO PENDIENTE</span>
        <span class="value strong">${escapeHtml(formatTicketAmount(pendingBalance))}</span>
      </div>`
          : ""
      }

      <div class="separator"></div>

      ${
        shouldShowPendingBillingWarning(payload)
          ? `
            <div class="warning">PENDIENTE DE FACTURACION</div>
            <div class="subline">${escapeHtml((payload.billingError ?? "FALLO LA CONEXION CON ARCA").toUpperCase())}</div>
            <div class="separator"></div>
          `
          : ""
      }

      <div class="center footer-legend">REGIMEN DE TRANSPARENCIA FISCAL AL</div>
      <div class="center footer-legend">CONSUMIDOR (LEY 27.743)</div>
      <div class="center">${escapeHtml(vatLabel(payload, printableFiscalInvoice))}: ${escapeHtml(formatTicketAmount(vatAmount))}</div>

      ${
        qrDataUrl
          ? `
            <div class="qr-block">
              <img src="${qrDataUrl}" alt="QR ARCA" />
            </div>
          `
          : ""
      }

      ${
        printableFiscalInvoice
          ? `
            <div class="center strong">CAE ${escapeHtml(printableFiscalInvoice.cae)}</div>
            <div class="center">VTO. CAE ${escapeHtml(printableFiscalInvoice.caeDueDate)}</div>
          `
          : ""
      }
      <div class="manual-tear-feed" aria-hidden="true"></div>
    </main>
  </body>
</html>`;
}

async function downloadExistingFiscalPdf(payload: TicketPayload) {
  const printableFiscalInvoice = resolvePrintableFiscalInvoice(payload);
  const pdfUrl = printableFiscalInvoice?.pdfUrl;

  if (!pdfUrl) {
    return false;
  }

  try {
    const response = await fetch(pdfUrl);

    if (!response.ok) {
      throw new Error("No se pudo descargar el PDF fiscal.");
    }

    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = `ticket-${formatTicketNumber(printableFiscalInvoice?.voucherNumber ?? payload.ticketNumber)}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();

    window.setTimeout(() => {
      URL.revokeObjectURL(objectUrl);
    }, 1000);

    return true;
  } catch {
    window.open(pdfUrl, "_blank", "noopener,noreferrer");
    return true;
  }
}

function openUrlInPopup(url: string, popup?: Window | null) {
  if (popup && !popup.closed) {
    popup.location.href = url;
    popup.focus();
    return true;
  }

  const opened = window.open(url, "_blank", "noopener,noreferrer");
  return Boolean(opened);
}

export async function downloadSaleReceiptPdf(sale: AnySale) {
  const payload = extractTicketPayload(sale);
  const printableInvoiceType = resolveReceiptVariant(payload);
  const printableFiscalInvoice = resolvePrintableFiscalInvoice(payload);

  if (await downloadExistingFiscalPdf(payload)) {
    return;
  }

  const qrDataUrl = await buildArcaQrDataUrl({
    businessCuil: payload.businessCuil,
    createdAt: payload.createdAt,
    fiscalInvoice: printableFiscalInvoice,
  });

  const estimatedHeight = Math.max(
    180,
    110 +
      payload.items.length * 15 +
      payload.paymentBreakdown.length * 7 +
      (payload.initialPayment != null && payload.initialPayment < payload.total ? 7 : 0) +
      (payload.discountAmount > 0 ? 7 : 0) +
      (payload.customer ? 14 : 0) +
      (shouldShowPendingBillingWarning(payload) ? 18 : 0) +
      (qrDataUrl ? 45 : 0) +
      (printableFiscalInvoice ? 16 : 0) +
      RECEIPT_MANUAL_TEAR_FEED_MM,
  );

  const doc = new jsPDF({ unit: "mm", format: [RECEIPT_PAPER_WIDTH_MM, estimatedHeight] });
  let y = 6;

  const leftLine = (text: string, size = 9, bold = false) => {
    doc.setFont("courier", bold ? "bold" : "normal");
    doc.setFontSize(size);
    const lines = doc.splitTextToSize(text, RECEIPT_CONTENT_WIDTH_MM);
    doc.text(lines, RECEIPT_MARGIN_MM, y);
    y += lines.length * (size >= 11 ? 5 : 4.2);
  };

  const centerLine = (text: string, size = 9, bold = false) => {
    doc.setFont("courier", bold ? "bold" : "normal");
    doc.setFontSize(size);
    const lines = doc.splitTextToSize(text, RECEIPT_CONTENT_WIDTH_MM - 2);
    lines.forEach((line: string) => {
      doc.text(line, RECEIPT_CENTER_X_MM, y, { align: "center" });
      y += size >= 11 ? 5 : 4.2;
    });
  };

  const twoCol = (left: string, right: string, size = 9, bold = false) => {
    doc.setFont("courier", bold ? "bold" : "normal");
    doc.setFontSize(size);
    const leftLines = doc.splitTextToSize(left, RECEIPT_CONTENT_WIDTH_MM - 22);
    leftLines.forEach((line: string, index: number) => {
      doc.text(line, RECEIPT_MARGIN_MM, y);
      if (index === 0) {
        doc.text(right, RECEIPT_RIGHT_EDGE_MM, y, { align: "right" });
      }
      y += size >= 11 ? 5 : 4.2;
    });
  };

  const separator = () => {
    doc.line(RECEIPT_MARGIN_MM, y, RECEIPT_RIGHT_EDGE_MM, y);
    y += 4;
  };

  const vatAmount = printableFiscalInvoice?.vatAmount ?? calculateVatAmount(payload.total, payload.taxRate);
  const showDiscount = payload.discountAmount > 0;
  const showConsumerLabel =
    printableInvoiceType === "consumer_final" ||
    printableFiscalInvoice?.documentType === 99 ||
    printableFiscalInvoice?.documentNumber === 0;

  leftLine(payload.businessName.toUpperCase(), 13, true);
  if (printableFiscalInvoice?.issuerName) leftLine(printableFiscalInvoice.issuerName, 9);
  if (payload.businessAddress) {
    leftLine(payload.businessAddress.toUpperCase(), 9);
  }
  if (payload.businessCuil) {
    leftLine(`CUIT NRO.: ${payload.businessCuil}`, 9);
  }
  if (showConsumerLabel) {
    leftLine("A CONSUMIDOR FINAL", 9);
  }
  if (payload.customer) {
    leftLine(`CLIENTE: ${payload.customer.name.toUpperCase()}`, 9);
    if (payload.customer.documentNumber) {
      leftLine(`${customerDocumentTypeLabel(payload.customer.documentType)}: ${payload.customer.documentNumber}`, 9);
    }
    if (payload.customer.address) {
      leftLine(`DOMICILIO: ${payload.customer.address.toUpperCase()}`, 8);
    }
  }

  separator();

  leftLine(`COD. ${formatTicketCode(printableInvoiceType, printableFiscalInvoice)} - ${invoiceLabel(printableInvoiceType, printableFiscalInvoice)}`, 9);
  if (printableFiscalInvoice?.legend) leftLine(printableFiscalInvoice.legend, 8);
  leftLine(`P.V. NRO. ${formatPointOfSale(printableFiscalInvoice)} - NRO. T. ${formatTicketNumber(printableFiscalInvoice?.voucherNumber ?? payload.ticketNumber)}`, 9);
  leftLine(`FECHA ${formatTicketDate(payload.createdAt, printableFiscalInvoice?.fiscalDate)}    HORA ${formatTicketTime(payload.createdAt)}`, 9);

  separator();

  payload.items.forEach((item) => {
    twoCol(item.description.toUpperCase(), formatTicketAmount(item.lineTotal), 9, true);
    leftLine(`${item.quantity} X ${formatTicketAmount(item.unitPrice)}`, 8);
    if (item.barcode) {
      leftLine(`COD: ${item.barcode}`, 8);
    }
    y += 1;
  });

  separator();
  twoCol("SUBTOTAL", formatTicketAmount(payload.subtotal), 9, true);
  if (showDiscount) {
    twoCol(`DESCUENTO ${formatTicketAmount(payload.discountPercentage)}%`, `-${formatTicketAmount(payload.discountAmount)}`, 9);
  }

  separator();
  leftLine("RECIBIMOS", 9, true);
  payload.paymentBreakdown.forEach((entry) => {
    twoCol(PAYMENT_LABELS[entry.method], formatTicketAmount(entry.amount), 9);
  });

  separator();
  twoCol("TOTAL", formatTicketAmount(payload.total), 13, true);
  if (payload.initialPayment != null && payload.initialPayment < payload.total) {
    twoCol("SALDO PENDIENTE", formatTicketAmount(roundAmount(payload.total - payload.initialPayment)), 9, true);
  }

  separator();

  if (shouldShowPendingBillingWarning(payload)) {
    leftLine("PENDIENTE DE FACTURACION", 9, true);
    leftLine((payload.billingError ?? "FALLO LA CONEXION CON ARCA").toUpperCase(), 8);
    separator();
  }

  centerLine("REGIMEN DE TRANSPARENCIA FISCAL AL", 9, true);
  centerLine("CONSUMIDOR (LEY 27.743)", 9, true);
  centerLine(`${vatLabel(payload, printableFiscalInvoice)}: ${formatTicketAmount(vatAmount)}`, 9);

  if (qrDataUrl) {
    y += 2;
    doc.addImage(qrDataUrl, "PNG", RECEIPT_CENTER_X_MM - RECEIPT_QR_SIZE_MM / 2, y, RECEIPT_QR_SIZE_MM, RECEIPT_QR_SIZE_MM);
    y += RECEIPT_QR_SIZE_MM + 4;
  }

  if (printableFiscalInvoice) {
    centerLine(`CAE ${printableFiscalInvoice.cae}`, 8, true);
    centerLine(`VTO. CAE ${printableFiscalInvoice.caeDueDate}`, 8);
  }

  doc.save(`ticket-${formatTicketNumber(printableFiscalInvoice?.voucherNumber ?? payload.ticketNumber)}.pdf`);
}

function closePrintWindow(popup?: Window | null) {
  if (!popup || popup.closed) {
    return;
  }

  popup.close();
}

export function prepareSaleReceiptPrintWindow() {
  return window.open("", "_blank", "noopener,noreferrer,width=420,height=720");
}

export async function openSaleReceiptPdfPreview(sale: AnySale, options?: PrintSaleReceiptOptions) {
  const payload = extractTicketPayload(sale);
  const printableInvoiceType = resolveReceiptVariant(payload);
  const printableFiscalInvoice = resolvePrintableFiscalInvoice(payload);
  const fiscalPdfUrl = printableFiscalInvoice?.pdfUrl;
  const popup = options?.printWindow && !options.printWindow.closed ? options.printWindow : null;

  if (fiscalPdfUrl) {
    return openUrlInPopup(fiscalPdfUrl, popup);
  }

  const qrDataUrl = await buildArcaQrDataUrl({
    businessCuil: payload.businessCuil,
    createdAt: payload.createdAt,
    fiscalInvoice: printableFiscalInvoice,
  });

  const estimatedHeight = Math.max(
    180,
    110 +
      payload.items.length * 15 +
      payload.paymentBreakdown.length * 7 +
      (payload.initialPayment != null && payload.initialPayment < payload.total ? 7 : 0) +
      (payload.discountAmount > 0 ? 7 : 0) +
      (payload.customer ? 14 : 0) +
      (shouldShowPendingBillingWarning(payload) ? 18 : 0) +
      (qrDataUrl ? 45 : 0) +
      (printableFiscalInvoice ? 16 : 0) +
      RECEIPT_MANUAL_TEAR_FEED_MM,
  );

  const doc = new jsPDF({ unit: "mm", format: [RECEIPT_PAPER_WIDTH_MM, estimatedHeight] });
  let y = 6;

  const leftLine = (text: string, size = 9, bold = false) => {
    doc.setFont("courier", bold ? "bold" : "normal");
    doc.setFontSize(size);
    const lines = doc.splitTextToSize(text, RECEIPT_CONTENT_WIDTH_MM);
    doc.text(lines, RECEIPT_MARGIN_MM, y);
    y += lines.length * (size >= 11 ? 5 : 4.2);
  };

  const centerLine = (text: string, size = 9, bold = false) => {
    doc.setFont("courier", bold ? "bold" : "normal");
    doc.setFontSize(size);
    const lines = doc.splitTextToSize(text, RECEIPT_CONTENT_WIDTH_MM - 2);
    lines.forEach((line: string) => {
      doc.text(line, RECEIPT_CENTER_X_MM, y, { align: "center" });
      y += size >= 11 ? 5 : 4.2;
    });
  };

  const twoCol = (left: string, right: string, size = 9, bold = false) => {
    doc.setFont("courier", bold ? "bold" : "normal");
    doc.setFontSize(size);
    const leftLines = doc.splitTextToSize(left, RECEIPT_CONTENT_WIDTH_MM - 22);
    leftLines.forEach((line: string, index: number) => {
      doc.text(line, RECEIPT_MARGIN_MM, y);
      if (index === 0) {
        doc.text(right, RECEIPT_RIGHT_EDGE_MM, y, { align: "right" });
      }
      y += size >= 11 ? 5 : 4.2;
    });
  };

  const separator = () => {
    doc.line(RECEIPT_MARGIN_MM, y, RECEIPT_RIGHT_EDGE_MM, y);
    y += 4;
  };

  const vatAmount = printableFiscalInvoice?.vatAmount ?? calculateVatAmount(payload.total, payload.taxRate);
  const showDiscount = payload.discountAmount > 0;
  const showConsumerLabel =
    printableInvoiceType === "consumer_final" ||
    printableFiscalInvoice?.documentType === 99 ||
    printableFiscalInvoice?.documentNumber === 0;

  leftLine(payload.businessName.toUpperCase(), 13, true);
  if (printableFiscalInvoice?.issuerName) leftLine(printableFiscalInvoice.issuerName, 9);
  if (payload.businessAddress) leftLine(payload.businessAddress.toUpperCase(), 9);
  if (payload.businessCuil) leftLine(`CUIT NRO.: ${payload.businessCuil}`, 9);
  if (showConsumerLabel) leftLine("A CONSUMIDOR FINAL", 9);
  if (payload.customer) {
    leftLine(`CLIENTE: ${payload.customer.name.toUpperCase()}`, 9);
    if (payload.customer.documentNumber) {
      leftLine(`${customerDocumentTypeLabel(payload.customer.documentType)}: ${payload.customer.documentNumber}`, 9);
    }
    if (payload.customer.address) leftLine(`DOMICILIO: ${payload.customer.address.toUpperCase()}`, 8);
  }

  separator();
  leftLine(`COD. ${formatTicketCode(printableInvoiceType, printableFiscalInvoice)} - ${invoiceLabel(printableInvoiceType, printableFiscalInvoice)}`, 9);
  if (printableFiscalInvoice?.legend) leftLine(printableFiscalInvoice.legend, 8);
  leftLine(`P.V. NRO. ${formatPointOfSale(printableFiscalInvoice)} - NRO. T. ${formatTicketNumber(printableFiscalInvoice?.voucherNumber ?? payload.ticketNumber)}`, 9);
  leftLine(`FECHA ${formatTicketDate(payload.createdAt, printableFiscalInvoice?.fiscalDate)}    HORA ${formatTicketTime(payload.createdAt)}`, 9);
  separator();

  payload.items.forEach((item) => {
    twoCol(item.description.toUpperCase(), formatTicketAmount(item.lineTotal), 9, true);
    leftLine(`${item.quantity} X ${formatTicketAmount(item.unitPrice)}`, 8);
    if (item.barcode) leftLine(`COD: ${item.barcode}`, 8);
    y += 1;
  });

  separator();
  twoCol("SUBTOTAL", formatTicketAmount(payload.subtotal), 9, true);
  if (showDiscount) twoCol(`DESCUENTO ${formatTicketAmount(payload.discountPercentage)}%`, `-${formatTicketAmount(payload.discountAmount)}`, 9);
  separator();
  leftLine("RECIBIMOS", 9, true);
  payload.paymentBreakdown.forEach((entry) => twoCol(PAYMENT_LABELS[entry.method], formatTicketAmount(entry.amount), 9));
  separator();
  twoCol("TOTAL", formatTicketAmount(payload.total), 13, true);
  if (payload.initialPayment != null && payload.initialPayment < payload.total) {
    twoCol("SALDO PENDIENTE", formatTicketAmount(roundAmount(payload.total - payload.initialPayment)), 9, true);
  }
  separator();

  if (shouldShowPendingBillingWarning(payload)) {
    leftLine("PENDIENTE DE FACTURACION", 9, true);
    leftLine((payload.billingError ?? "FALLO LA CONEXION CON ARCA").toUpperCase(), 8);
    separator();
  }

  centerLine("REGIMEN DE TRANSPARENCIA FISCAL AL", 9, true);
  centerLine("CONSUMIDOR (LEY 27.743)", 9, true);
  centerLine(`${vatLabel(payload, printableFiscalInvoice)}: ${formatTicketAmount(vatAmount)}`, 9);

  if (qrDataUrl) {
    y += 2;
    doc.addImage(qrDataUrl, "PNG", RECEIPT_CENTER_X_MM - RECEIPT_QR_SIZE_MM / 2, y, RECEIPT_QR_SIZE_MM, RECEIPT_QR_SIZE_MM);
    y += RECEIPT_QR_SIZE_MM + 4;
  }

  if (printableFiscalInvoice) {
    centerLine(`CAE ${printableFiscalInvoice.cae}`, 8, true);
    centerLine(`VTO. CAE ${printableFiscalInvoice.caeDueDate}`, 8);
  }

  const blob = doc.output("blob");
  const objectUrl = URL.createObjectURL(blob);
  const opened = openUrlInPopup(objectUrl, popup);

  if (opened) {
    window.setTimeout(() => {
      URL.revokeObjectURL(objectUrl);
    }, 60000);
  } else {
    URL.revokeObjectURL(objectUrl);
  }

  return opened;
}

export async function tryPrintSaleReceipt(sale: AnySale, options?: PrintSaleReceiptOptions) {
  const popup = options?.printWindow && !options.printWindow.closed ? options.printWindow : prepareSaleReceiptPrintWindow();

  if (!popup) {
    return false;
  }

  const html = await buildSaleReceiptHtml(sale);
  try {
    popup.document.open();
    popup.document.write(html);
    popup.document.close();
    popup.focus();
  } catch {
    closePrintWindow(popup);
    return false;
  }

  return true;
}

export async function deliverSaleReceipt(sale: AnySale, options?: PrintSaleReceiptOptions) {
  const openedPreview = await openSaleReceiptPdfPreview(sale, options);

  if (!openedPreview) {
    closePrintWindow(options?.printWindow);
    await downloadSaleReceiptPdf(sale);
    return { mode: "pdf" as const };
  }

  return { mode: "print" as const };
}

export async function createSaleReceiptPreview(sale: AnySale): Promise<SaleReceiptPreview> {
  const payload = extractTicketPayload(sale);
  const printableInvoiceType = resolveReceiptVariant(payload);
  const printableFiscalInvoice = resolvePrintableFiscalInvoice(payload);
  const fileName = `ticket-${formatTicketNumber(printableFiscalInvoice?.voucherNumber ?? payload.ticketNumber)}.pdf`;
  const fiscalPdfUrl = printableFiscalInvoice?.pdfUrl;

  if (fiscalPdfUrl) {
    return {
      fileName,
      url: fiscalPdfUrl,
    };
  }

  const qrDataUrl = await buildArcaQrDataUrl({
    businessCuil: payload.businessCuil,
    createdAt: payload.createdAt,
    fiscalInvoice: printableFiscalInvoice,
  });

  const estimatedHeight = Math.max(
    180,
    110 +
      payload.items.length * 15 +
      payload.paymentBreakdown.length * 7 +
      (payload.initialPayment != null && payload.initialPayment < payload.total ? 7 : 0) +
      (payload.discountAmount > 0 ? 7 : 0) +
      (payload.customer ? 14 : 0) +
      (shouldShowPendingBillingWarning(payload) ? 18 : 0) +
      (qrDataUrl ? 45 : 0) +
      (printableFiscalInvoice ? 16 : 0) +
      RECEIPT_MANUAL_TEAR_FEED_MM,
  );

  const doc = new jsPDF({ unit: "mm", format: [RECEIPT_PAPER_WIDTH_MM, estimatedHeight] });
  let y = 6;

  const leftLine = (text: string, size = 9, bold = false) => {
    doc.setFont("courier", bold ? "bold" : "normal");
    doc.setFontSize(size);
    const lines = doc.splitTextToSize(text, RECEIPT_CONTENT_WIDTH_MM);
    doc.text(lines, RECEIPT_MARGIN_MM, y);
    y += lines.length * (size >= 11 ? 5 : 4.2);
  };

  const centerLine = (text: string, size = 9, bold = false) => {
    doc.setFont("courier", bold ? "bold" : "normal");
    doc.setFontSize(size);
    const lines = doc.splitTextToSize(text, RECEIPT_CONTENT_WIDTH_MM - 2);
    lines.forEach((line: string) => {
      doc.text(line, RECEIPT_CENTER_X_MM, y, { align: "center" });
      y += size >= 11 ? 5 : 4.2;
    });
  };

  const twoCol = (left: string, right: string, size = 9, bold = false) => {
    doc.setFont("courier", bold ? "bold" : "normal");
    doc.setFontSize(size);
    const leftLines = doc.splitTextToSize(left, RECEIPT_CONTENT_WIDTH_MM - 22);
    leftLines.forEach((line: string, index: number) => {
      doc.text(line, RECEIPT_MARGIN_MM, y);
      if (index === 0) {
        doc.text(right, RECEIPT_RIGHT_EDGE_MM, y, { align: "right" });
      }
      y += size >= 11 ? 5 : 4.2;
    });
  };

  const separator = () => {
    doc.line(RECEIPT_MARGIN_MM, y, RECEIPT_RIGHT_EDGE_MM, y);
    y += 4;
  };

  const vatAmount = printableFiscalInvoice?.vatAmount ?? calculateVatAmount(payload.total, payload.taxRate);
  const showDiscount = payload.discountAmount > 0;
  const showConsumerLabel =
    printableInvoiceType === "consumer_final" ||
    printableFiscalInvoice?.documentType === 99 ||
    printableFiscalInvoice?.documentNumber === 0;

  leftLine(payload.businessName.toUpperCase(), 13, true);
  if (printableFiscalInvoice?.issuerName) leftLine(printableFiscalInvoice.issuerName, 9);
  if (payload.businessAddress) leftLine(payload.businessAddress.toUpperCase(), 9);
  if (payload.businessCuil) leftLine(`CUIT NRO.: ${payload.businessCuil}`, 9);
  if (showConsumerLabel) leftLine("A CONSUMIDOR FINAL", 9);
  if (payload.customer) {
    leftLine(`CLIENTE: ${payload.customer.name.toUpperCase()}`, 9);
    if (payload.customer.documentNumber) {
      leftLine(`${customerDocumentTypeLabel(payload.customer.documentType)}: ${payload.customer.documentNumber}`, 9);
    }
    if (payload.customer.address) leftLine(`DOMICILIO: ${payload.customer.address.toUpperCase()}`, 8);
  }

  separator();
  leftLine(`COD. ${formatTicketCode(printableInvoiceType, printableFiscalInvoice)} - ${invoiceLabel(printableInvoiceType, printableFiscalInvoice)}`, 9);
  if (printableFiscalInvoice?.legend) leftLine(printableFiscalInvoice.legend, 8);
  leftLine(`P.V. NRO. ${formatPointOfSale(printableFiscalInvoice)} - NRO. T. ${formatTicketNumber(printableFiscalInvoice?.voucherNumber ?? payload.ticketNumber)}`, 9);
  leftLine(`FECHA ${formatTicketDate(payload.createdAt, printableFiscalInvoice?.fiscalDate)}    HORA ${formatTicketTime(payload.createdAt)}`, 9);
  separator();

  payload.items.forEach((item) => {
    twoCol(item.description.toUpperCase(), formatTicketAmount(item.lineTotal), 9, true);
    leftLine(`${item.quantity} X ${formatTicketAmount(item.unitPrice)}`, 8);
    if (item.barcode) leftLine(`COD: ${item.barcode}`, 8);
    y += 1;
  });

  separator();
  twoCol("SUBTOTAL", formatTicketAmount(payload.subtotal), 9, true);
  if (showDiscount) twoCol(`DESCUENTO ${formatTicketAmount(payload.discountPercentage)}%`, `-${formatTicketAmount(payload.discountAmount)}`, 9);
  separator();
  leftLine("RECIBIMOS", 9, true);
  payload.paymentBreakdown.forEach((entry) => twoCol(PAYMENT_LABELS[entry.method], formatTicketAmount(entry.amount), 9));
  separator();
  twoCol("TOTAL", formatTicketAmount(payload.total), 13, true);
  if (payload.initialPayment != null && payload.initialPayment < payload.total) {
    twoCol("SALDO PENDIENTE", formatTicketAmount(roundAmount(payload.total - payload.initialPayment)), 9, true);
  }
  separator();

  if (shouldShowPendingBillingWarning(payload)) {
    leftLine("PENDIENTE DE FACTURACION", 9, true);
    leftLine((payload.billingError ?? "FALLO LA CONEXION CON ARCA").toUpperCase(), 8);
    separator();
  }

  centerLine("REGIMEN DE TRANSPARENCIA FISCAL AL", 9, true);
  centerLine("CONSUMIDOR (LEY 27.743)", 9, true);
  centerLine(`${vatLabel(payload, printableFiscalInvoice)}: ${formatTicketAmount(vatAmount)}`, 9);

  if (qrDataUrl) {
    y += 2;
    doc.addImage(qrDataUrl, "PNG", RECEIPT_CENTER_X_MM - RECEIPT_QR_SIZE_MM / 2, y, RECEIPT_QR_SIZE_MM, RECEIPT_QR_SIZE_MM);
    y += RECEIPT_QR_SIZE_MM + 4;
  }

  if (printableFiscalInvoice) {
    centerLine(`CAE ${printableFiscalInvoice.cae}`, 8, true);
    centerLine(`VTO. CAE ${printableFiscalInvoice.caeDueDate}`, 8);
  }

  const blob = doc.output("blob");
  const objectUrl = URL.createObjectURL(blob);

  return {
    fileName,
    url: objectUrl,
    cleanup: () => URL.revokeObjectURL(objectUrl),
  };
}
