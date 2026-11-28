"use client";

import { jsPDF } from "jspdf";

import type { InvoiceLetter, SaleDetail, SaleSummary } from "@/lib/api";
import { FISCAL_DOCUMENT_TYPES } from "@/lib/invoice-checkout";
import { buildArcaQrDataUrl } from "@/lib/printing/arca-qr";
import {
  THERMAL_CONTENT_WIDTH_MM as RECEIPT_CONTENT_WIDTH_MM,
  THERMAL_MARGIN_MM as RECEIPT_MARGIN_MM,
  THERMAL_PAPER_WIDTH_MM as RECEIPT_PAPER_WIDTH_MM,
  thermalPageSizingScript,
} from "@/lib/printing/thermal-paper";

const PAYMENT_LABELS = {
  cash: "EFECTIVO",
  transfer: "TRANSFERENCIA",
  credit_card: "TARJETA DE CREDITO",
  debit_card: "TARJETA DE DEBITO",
  mixed: "PAGO MIXTO",
} as const;

const RECEIPT_RIGHT_EDGE_MM = RECEIPT_PAPER_WIDTH_MM - RECEIPT_MARGIN_MM;
const RECEIPT_CENTER_X_MM = RECEIPT_PAPER_WIDTH_MM / 2;
const RECEIPT_QR_SIZE_MM = 30;
const RECEIPT_TOP_MARGIN_MM = 2;
const RECEIPT_MANUAL_TEAR_FEED_MM = 8;

type AnySale = SaleSummary | SaleDetail;

type TicketItem = {
  description: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  barcode?: string | null;
};

type TicketCustomer = {
  id?: string;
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
  invoiceLetter?: InvoiceLetter;
  recipientIvaLabel?: string;
  recipientLegend?: string;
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
  return FISCAL_DOCUMENT_TYPES.find(option => option.value === documentType)?.label ?? "DOC";
}

function buildCustomerHtml(customer: TicketCustomer | null, ivaLabel?: string) {
  if (!customer) {
    return "";
  }

  const documentNumber = customer.documentNumber?.trim();
  const address = customer.address?.trim();

  return `
      ${customer.name ? `<div class="line">CLIENTE: ${escapeHtml(customer.name.toUpperCase())}</div>` : ""}
      ${ivaLabel ? `<div class="line">${escapeHtml(ivaLabel)}</div>` : ""}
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

function invoiceLabel(invoiceType: TicketPayload["invoiceType"], fiscalInvoice: TicketPayload["fiscalInvoice"], letter?: InvoiceLetter) {
  if (fiscalInvoice?.voucherType === 1) {
    return "FACTURA A";
  }

  if (fiscalInvoice?.voucherType === 6) {
    return "FACTURA B";
  }

  if (fiscalInvoice?.voucherType === 51) {
    return letter === "A" || fiscalInvoice.issuerName ? "FACTURA A" : "FACTURA M";
  }

  if (fiscalInvoice?.voucherType === 11) {
    return "FACTURA C";
  }

  return invoiceType === "fiscal_ticket" ? "TICKET FISCAL" : "TICKET INTERNO";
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
    invoiceLetter: payload.invoiceLetter,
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
    recipientIvaLabel: payload.recipientIvaLabel,
    recipientLegend: payload.recipientLegend,
    customer: payload.invoiceLetter ? payload.customer ?? null : payload.customer ?? sale.customer ?? null,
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
    payload.customer?.conditionIvaReceptorId
      ? payload.customer.conditionIvaReceptorId === 5
      : printableInvoiceType === "consumer_final" || printableFiscalInvoice?.documentType === 99;
  const customerHtml = buildCustomerHtml(payload.customer, payload.recipientIvaLabel);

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
          <div class="line strong">${escapeHtml(item.description.toUpperCase())}</div>
          <div class="row">
            <span class="label">${escapeHtml(`${item.quantity} X ${formatTicketAmount(item.unitPrice)}`)}</span>
            <span class="value strong">${escapeHtml(formatTicketAmount(item.lineTotal))}</span>
          </div>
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
        padding: ${RECEIPT_TOP_MARGIN_MM}mm ${RECEIPT_MARGIN_MM}mm 0;
        font-size: 10px;
        line-height: 1.25;
        overflow-wrap: anywhere;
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
        gap: 5px;
        margin: 1px 0;
      }
      .label {
        flex: 1 1 auto;
        min-width: 0;
        white-space: pre-wrap;
      }
      .value {
        flex: 0 0 auto;
        max-width: 55%;
        text-align: right;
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
        font-size: 14px;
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

      <div class="line">COD. ${escapeHtml(formatTicketCode(printableInvoiceType, printableFiscalInvoice))} - ${escapeHtml(invoiceLabel(printableInvoiceType, printableFiscalInvoice, payload.invoiceLetter))}</div>
      ${printableFiscalInvoice?.legend ? `<div class="line">${escapeHtml(printableFiscalInvoice.legend)}</div>` : ""}
      ${payload.recipientLegend ? `<div class="line">${escapeHtml(payload.recipientLegend)}</div>` : ""}
      <div class="line">P.V. ${escapeHtml(formatPointOfSale(printableFiscalInvoice))} T. ${escapeHtml(formatTicketNumber(printableFiscalInvoice?.voucherNumber ?? payload.ticketNumber))}</div>
      <div class="line">${escapeHtml(formatTicketDate(payload.createdAt, printableFiscalInvoice?.fiscalDate))} · ${escapeHtml(formatTicketTime(payload.createdAt))}</div>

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

      <div class="center footer-legend">REGIMEN DE TRANSPARENCIA FISCAL AL CONSUMIDOR (LEY 27.743)</div>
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
    ${thermalPageSizingScript}
  </body>
</html>`;
}

function saleReceiptFileName(payload: TicketPayload) {
  const fiscalInvoice = resolvePrintableFiscalInvoice(payload);
  return `ticket-${formatTicketNumber(fiscalInvoice?.voucherNumber ?? payload.ticketNumber)}.pdf`;
}

export async function buildSaleReceiptPdf(sale: AnySale) {
  const payload = extractTicketPayload(sale);
  const printableInvoiceType = resolveReceiptVariant(payload);
  const printableFiscalInvoice = resolvePrintableFiscalInvoice(payload);
  const qrDataUrl = await buildArcaQrDataUrl({
    businessCuil: payload.businessCuil,
    createdAt: payload.createdAt,
    fiscalInvoice: printableFiscalInvoice,
  });

  const measure = new jsPDF({ unit: "mm" });
  const maxPageHeight = 5000; // Keep below jsPDF's page dimension limit.
  type Block = { draw: (doc: jsPDF, y: number) => void; y: number };
  const pages: { height: number; blocks: Block[] }[] = [{ height: RECEIPT_TOP_MARGIN_MM, blocks: [] }];
  let page = pages[0];

  const addBlock = (height: number, draw: Block["draw"]) => {
    if (page.height + height + RECEIPT_MANUAL_TEAR_FEED_MM > maxPageHeight) {
      page = { height: RECEIPT_TOP_MARGIN_MM, blocks: [] };
      pages.push(page);
    }
    page.blocks.push({ draw, y: page.height });
    page.height += height;
  };

  const setFont = (doc: jsPDF, size: number, bold: boolean) =>
    doc.setFont("courier", bold ? "bold" : "normal").setFontSize(size);

  const line = (text: string, size: number, bold: boolean, align: "left" | "center", right?: string) => {
    const x = align === "center" ? RECEIPT_CENTER_X_MM : RECEIPT_MARGIN_MM;
    addBlock(size >= 11 ? 5 : 3.8, (doc, y) => {
      setFont(doc, size, bold);
      doc.text(text, x, y + size * 25.4 / 72, { align });
      if (right) doc.text(right, RECEIPT_RIGHT_EDGE_MM, y + size * 25.4 / 72, { align: "right" });
    });
  };

  const wrap = (text: string, size: number, bold: boolean, width = RECEIPT_CONTENT_WIDTH_MM) =>
    setFont(measure, size, bold).splitTextToSize(text, width) as string[];
  const leftLine = (text: string, size = 8.5, bold = false) =>
    wrap(text, size, bold).forEach(part => line(part, size, bold, "left"));
  const centerLine = (text: string, size = 8.5, bold = false) =>
    wrap(text, size, bold).forEach(part => line(part, size, bold, "center"));

  const twoCol = (left: string, right: string, size = 8.5, bold = false) => {
    const rightWidth = setFont(measure, size, bold).getTextWidth(right);
    const leftWidth = RECEIPT_CONTENT_WIDTH_MM - rightWidth - 2;
    if (leftWidth < 10) {
      leftLine(left, size, bold);
      for (const part of wrap(right, size, bold)) line("", size, bold, "left", part);
      return;
    }
    wrap(left, size, bold, leftWidth).forEach((part, index) => {
      line(part, size, bold, "left", index === 0 ? right : undefined);
    });
  };

  const separator = () => addBlock(3.5, (doc, y) =>
    doc.line(RECEIPT_MARGIN_MM, y + 1.5, RECEIPT_RIGHT_EDGE_MM, y + 1.5));

  const vatAmount = printableFiscalInvoice?.vatAmount ?? calculateVatAmount(payload.total, payload.taxRate);
  const showDiscount = payload.discountAmount > 0;
  const showConsumerLabel =
    payload.customer?.conditionIvaReceptorId
      ? payload.customer.conditionIvaReceptorId === 5
      : printableInvoiceType === "consumer_final" || printableFiscalInvoice?.documentType === 99;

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
    if (payload.customer.name) leftLine(`CLIENTE: ${payload.customer.name.toUpperCase()}`, 9);
    if (payload.recipientIvaLabel) leftLine(payload.recipientIvaLabel, 8);
    if (payload.customer.documentNumber) {
      leftLine(`${customerDocumentTypeLabel(payload.customer.documentType)}: ${payload.customer.documentNumber}`, 9);
    }
    if (payload.customer.address) {
      leftLine(`DOMICILIO: ${payload.customer.address.toUpperCase()}`, 8);
    }
  }

  separator();

  leftLine(`COD. ${formatTicketCode(printableInvoiceType, printableFiscalInvoice)} - ${invoiceLabel(printableInvoiceType, printableFiscalInvoice, payload.invoiceLetter)}`, 9);
  if (printableFiscalInvoice?.legend) leftLine(printableFiscalInvoice.legend, 8);
  if (payload.recipientLegend) leftLine(payload.recipientLegend, 8);
  leftLine(`P.V. ${formatPointOfSale(printableFiscalInvoice)} T. ${formatTicketNumber(printableFiscalInvoice?.voucherNumber ?? payload.ticketNumber)}`, 9);
  leftLine(`${formatTicketDate(payload.createdAt, printableFiscalInvoice?.fiscalDate)} · ${formatTicketTime(payload.createdAt)}`, 9);

  separator();

  payload.items.forEach((item) => {
    leftLine(item.description.toUpperCase(), 8, true);
    twoCol(`${item.quantity} X ${formatTicketAmount(item.unitPrice)}`, formatTicketAmount(item.lineTotal), 8);
    if (item.barcode) {
      leftLine(`COD: ${item.barcode}`, 8);
    }
    addBlock(1, () => {});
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
  twoCol("TOTAL", formatTicketAmount(payload.total), 11, true);
  if (payload.initialPayment != null && payload.initialPayment < payload.total) {
    twoCol("SALDO PENDIENTE", formatTicketAmount(roundAmount(payload.total - payload.initialPayment)), 9, true);
  }

  separator();

  if (shouldShowPendingBillingWarning(payload)) {
    leftLine("PENDIENTE DE FACTURACION", 9, true);
    leftLine((payload.billingError ?? "FALLO LA CONEXION CON ARCA").toUpperCase(), 8);
    separator();
  }

  centerLine("REGIMEN DE TRANSPARENCIA FISCAL AL CONSUMIDOR (LEY 27.743)", 8, true);
  centerLine(`${vatLabel(payload, printableFiscalInvoice)}: ${formatTicketAmount(vatAmount)}`, 9);

  if (qrDataUrl) {
    addBlock(RECEIPT_QR_SIZE_MM + 6, (doc, y) => {
      doc.addImage(qrDataUrl, "PNG", RECEIPT_CENTER_X_MM - RECEIPT_QR_SIZE_MM / 2, y + 2, RECEIPT_QR_SIZE_MM, RECEIPT_QR_SIZE_MM);
    });
  }

  if (printableFiscalInvoice) {
    centerLine(`CAE ${printableFiscalInvoice.cae}`, 8, true);
    centerLine(`VTO. CAE ${printableFiscalInvoice.caeDueDate}`, 8);
  }

  const dimensions = (page: typeof pages[number]): [number, number] => [
    RECEIPT_PAPER_WIDTH_MM, Math.max(RECEIPT_PAPER_WIDTH_MM, Math.ceil(page.height + RECEIPT_MANUAL_TEAR_FEED_MM)),
  ];
  const doc = new jsPDF({ unit: "mm", format: dimensions(pages[0]), orientation: "portrait" });
  pages.forEach((page, index) => {
    if (index > 0) doc.addPage(dimensions(page), "portrait");
    doc.setLineWidth(0.2);
    page.blocks.forEach(block => block.draw(doc, block.y));
  });
  return doc;
}

export async function downloadSaleReceiptPdf(sale: AnySale) {
  const doc = await buildSaleReceiptPdf(sale);
  doc.save(saleReceiptFileName(extractTicketPayload(sale)));
}

export function prepareSaleReceiptPrintWindow() {
  const popup = window.open("", "_blank", "width=420,height=720");
  if (popup) popup.opener = null;
  return popup;
}

export async function openSaleReceiptPdfPreview(sale: AnySale, options?: PrintSaleReceiptOptions) {
  const popup = options?.printWindow && !options.printWindow.closed ? options.printWindow : prepareSaleReceiptPrintWindow();
  if (!popup) return false;
  try {
    const preview = await createSaleReceiptPreview(sale);
    if (popup.closed) {
      preview.cleanup?.();
      return false;
    }
    popup.location.href = preview.url;
    popup.focus();
    window.setTimeout(() => preview.cleanup?.(), 60000);
    return true;
  } catch (error) {
    popup.close();
    throw error;
  }
}

export function tryPrintSaleReceipt(sale: AnySale, options?: PrintSaleReceiptOptions) {
  return openSaleReceiptPdfPreview(sale, options);
}

export async function deliverSaleReceipt(sale: AnySale, options?: PrintSaleReceiptOptions) {
  if (await openSaleReceiptPdfPreview(sale, options)) {
    return { mode: "print" as const };
  }

  await downloadSaleReceiptPdf(sale);
  return { mode: "pdf" as const };
}

export async function createSaleReceiptPreview(sale: AnySale): Promise<SaleReceiptPreview> {
  const doc = await buildSaleReceiptPdf(sale);
  const url = URL.createObjectURL(doc.output("blob"));
  return {
    fileName: saleReceiptFileName(extractTicketPayload(sale)),
    url,
    cleanup: () => URL.revokeObjectURL(url),
  };
}
