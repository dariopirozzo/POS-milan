"use client";

import { jsPDF } from "jspdf";

import type { CashRegisterClosure } from "@/lib/api";

const PAYMENT_LABELS = {
  cash: "EFECTIVO",
  transfer: "TRANSFERENCIA",
  credit_card: "TARJETA CREDITO",
  debit_card: "TARJETA DEBITO",
} as const;

const RECEIPT_PAPER_WIDTH_MM = 80;
const RECEIPT_MARGIN_MM = 4;
const RECEIPT_CONTENT_WIDTH_MM = RECEIPT_PAPER_WIDTH_MM - RECEIPT_MARGIN_MM * 2;
const RECEIPT_RIGHT_EDGE_MM = RECEIPT_PAPER_WIDTH_MM - RECEIPT_MARGIN_MM;
const RECEIPT_CENTER_X_MM = RECEIPT_PAPER_WIDTH_MM / 2;

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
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

function formatDate(value: string | null) {
  if (!value) {
    return "-";
  }

  return new Intl.DateTimeFormat("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(value));
}

function formatTime(value: string | null) {
  if (!value) {
    return "-";
  }

  return new Intl.DateTimeFormat("es-AR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

function formatSessionCode(sessionId: string) {
  return sessionId.slice(-8).toUpperCase();
}

function detailRow(label: string, value: string) {
  return `
    <div class="row">
      <span class="label">${escapeHtml(label)}</span>
      <span class="value">${escapeHtml(value)}</span>
    </div>`;
}

function sumPaymentTotals(totals: Record<string, number> | null | undefined) {
  return Object.values(totals ?? {}).reduce((sum, value) => sum + Number(value ?? 0), 0);
}

export function buildCashRegisterClosureReceiptHtml(closure: CashRegisterClosure) {
  const paymentRows = Object.entries(closure.paymentTotals)
    .map(([method, amount]) =>
      detailRow(PAYMENT_LABELS[method as keyof typeof PAYMENT_LABELS], formatTicketAmount(Number(amount))),
    )
    .join("");
  const expenseRows = Object.entries(closure.supplierPaymentTotals ?? {})
    .map(([method, amount]) =>
      detailRow(PAYMENT_LABELS[method as keyof typeof PAYMENT_LABELS], formatTicketAmount(Number(amount))),
    )
    .join("");
  const supplierExpensesTotal = sumPaymentTotals(closure.supplierPaymentTotals);
  const cashAtClose = closure.openingCash - supplierExpensesTotal;
  const totalCash = closure.salesTotal + cashAtClose;

  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Cierre ${escapeHtml(formatSessionCode(closure.id))}</title>
    <style>
      :root { color-scheme: light; }
      * { box-sizing: border-box; }
      html, body {
        margin: 0;
        padding: 0;
        background: #fff;
        color: #111;
        font-family: "Courier New", Courier, monospace;
        font-weight: 700;
      }
      body { text-transform: uppercase; }
      .ticket {
        width: ${RECEIPT_PAPER_WIDTH_MM}mm;
        margin: 0 auto;
        padding: 5mm ${RECEIPT_MARGIN_MM}mm 6mm;
        font-size: 11px;
        line-height: 1.24;
      }
      .center {
        text-align: center;
      }
      .store-name {
        font-size: 20px;
        font-weight: 700;
        letter-spacing: 0.04em;
      }
      .title {
        margin-top: 2px;
        font-size: 13px;
        font-weight: 700;
      }
      .line {
        margin: 1px 0;
      }
      .separator {
        border-top: 1px dashed #111;
        margin: 6px 0;
      }
      .row {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 8px;
        margin: 2px 0;
      }
      .label {
        flex: 1 1 auto;
        min-width: 0;
      }
      .value {
        flex: 0 0 auto;
        max-width: 34mm;
        text-align: right;
        white-space: pre-wrap;
        word-break: break-word;
      }
      .strong {
        font-weight: 700;
      }
      .section-title {
        font-weight: 700;
        margin-bottom: 4px;
      }
      .total-row {
        font-size: 14px;
        font-weight: 700;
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
          padding-top: 5mm;
        }
      }
    </style>
  </head>
  <body>
    <main class="ticket">
      <div class="center store-name">Milan</div>
      <div class="center title">CIERRE DE CAJA</div>
      <div class="center line">SESION ${escapeHtml(formatSessionCode(closure.id))}</div>
      <div class="center line">FECHA ${escapeHtml(formatDate(closure.closedAt))} HORA ${escapeHtml(formatTime(closure.closedAt))}</div>

      <div class="separator"></div>

      ${detailRow("ABIERTA", `${formatDate(closure.openedAt)} ${formatTime(closure.openedAt)}`)}
      ${detailRow("CERRADA", `${formatDate(closure.closedAt)} ${formatTime(closure.closedAt)}`)}
      ${detailRow("ABIERTA POR", closure.openedBy?.name?.toUpperCase() ?? "-")}
      ${detailRow("CERRADA POR", closure.closedBy?.name?.toUpperCase() ?? "-")}

      <div class="separator"></div>

      ${detailRow("TRANSACCIONES", String(closure.salesCount))}
      ${detailRow("VENTAS", formatTicketAmount(closure.salesTotal))}
      ${detailRow("CAJA INICIAL", formatTicketAmount(closure.openingCash))}

      <div class="separator"></div>

      <div class="section-title">MEDIOS DE PAGO</div>
      ${paymentRows}

      <div class="separator"></div>
      <div class="section-title">EGRESOS PROVEEDORES</div>
      ${expenseRows}

      <div class="separator"></div>
      ${detailRow("CAJA AL CIERRE", formatTicketAmount(cashAtClose))}
      <div class="row total-row">
        <span class="label">TOTAL</span>
        <span class="value">${escapeHtml(formatTicketAmount(totalCash))}</span>
      </div>
    </main>
  </body>
</html>`;
}

export function downloadCashRegisterClosureReceiptPdf(closure: CashRegisterClosure) {
  const estimatedHeight = 120 + Object.keys(closure.paymentTotals).length * 6;
  const doc = new jsPDF({ unit: "mm", format: [RECEIPT_PAPER_WIDTH_MM, estimatedHeight] });
  let y = 6;

  const centerLine = (text: string, size = 9, bold = false) => {
    doc.setFont("courier", bold ? "bold" : "normal");
    doc.setFontSize(size);
    const lines = doc.splitTextToSize(text, RECEIPT_CONTENT_WIDTH_MM);
    lines.forEach((line: string) => {
      doc.text(line, RECEIPT_CENTER_X_MM, y, { align: "center" });
      y += size >= 11 ? 4.8 : 4.2;
    });
  };

  const twoCol = (left: string, right: string, size = 8, bold = false) => {
    doc.setFont("courier", bold ? "bold" : "normal");
    doc.setFontSize(size);
    const leftLines = doc.splitTextToSize(left, RECEIPT_CONTENT_WIDTH_MM - 28);
    leftLines.forEach((line: string, index: number) => {
      doc.text(line, RECEIPT_MARGIN_MM, y);
      if (index === 0) {
        doc.text(right, RECEIPT_RIGHT_EDGE_MM, y, { align: "right" });
      }
      y += 4;
    });
  };

  const separator = () => {
    doc.line(RECEIPT_MARGIN_MM, y, RECEIPT_RIGHT_EDGE_MM, y);
    y += 4;
  };

  centerLine("Milan", 14, true);
  centerLine("CIERRE DE CAJA", 10, true);
  centerLine(`SESION ${formatSessionCode(closure.id)}`, 8);
  centerLine(`FECHA ${formatDate(closure.closedAt)} HORA ${formatTime(closure.closedAt)}`, 8);

  separator();

  twoCol("ABIERTA", `${formatDate(closure.openedAt)} ${formatTime(closure.openedAt)}`);
  twoCol("CERRADA", `${formatDate(closure.closedAt)} ${formatTime(closure.closedAt)}`);
  twoCol("ABIERTA POR", closure.openedBy?.name?.toUpperCase() ?? "-");
  twoCol("CERRADA POR", closure.closedBy?.name?.toUpperCase() ?? "-");

  separator();

  twoCol("TRANSACCIONES", String(closure.salesCount));
  twoCol("VENTAS", formatTicketAmount(closure.salesTotal));
  twoCol("CAJA INICIAL", formatTicketAmount(closure.openingCash));

  separator();
  centerLine("MEDIOS DE PAGO", 8, true);

  Object.entries(closure.paymentTotals).forEach(([method, amount]) => {
    twoCol(PAYMENT_LABELS[method as keyof typeof PAYMENT_LABELS], formatTicketAmount(Number(amount)));
  });

  separator();
  centerLine("EGRESOS PROVEEDORES", 8, true);
  Object.entries(closure.supplierPaymentTotals ?? {}).forEach(([method, amount]) => {
    twoCol(PAYMENT_LABELS[method as keyof typeof PAYMENT_LABELS], formatTicketAmount(Number(amount)));
  });

  separator();
  const supplierExpensesTotal = sumPaymentTotals(closure.supplierPaymentTotals);
  const cashAtClose = closure.openingCash - supplierExpensesTotal;
  const totalCash = closure.salesTotal + cashAtClose;
  twoCol("CAJA AL CIERRE", formatTicketAmount(cashAtClose));
  twoCol("TOTAL", formatTicketAmount(totalCash), 9, true);

  doc.save(`cierre-caja-${formatSessionCode(closure.id)}.pdf`);
}

export async function tryPrintCashRegisterClosureReceipt(closure: CashRegisterClosure) {
  const popup = window.open("", "_blank", "noopener,noreferrer,width=420,height=720");

  if (!popup) {
    return false;
  }

  const html = buildCashRegisterClosureReceiptHtml(closure);

  popup.document.open();
  popup.document.write(html);
  popup.document.close();

  window.setTimeout(() => {
    popup.focus();
    popup.print();
  }, 250);

  return true;
}

export async function deliverCashRegisterClosureReceipt(closure: CashRegisterClosure) {
  const printed = await tryPrintCashRegisterClosureReceipt(closure);

  if (!printed) {
    downloadCashRegisterClosureReceiptPdf(closure);
    return { mode: "pdf" as const };
  }

  return { mode: "print" as const };
}
