"use client";

import { jsPDF } from "jspdf";
import { CASH_REGISTER_PAYMENT_LABELS } from "@/lib/cash-register-detail";
import type { CashRegisterClosure } from "@/lib/api/types";
import type { HistoricalShift } from "@/lib/api/cash-register";
import {
  THERMAL_CONTENT_WIDTH_MM as contentWidth,
  THERMAL_MARGIN_MM as margin,
  THERMAL_PAPER_WIDTH_MM as width,
  thermalPageSizingScript,
} from "@/lib/printing/thermal-paper";

export type CashRegisterTicket = CashRegisterClosure | HistoricalShift;

const brand = "Milan";
const maxValueWidth = contentWidth * 0.52;
const amounts = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateTime = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  day: "2-digit", month: "2-digit", year: "numeric",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

type Row = [label: string, value: string];
type Section = { title?: string; rows: Row[] };

export function isHistoricalCashTicket(closure: CashRegisterTicket): closure is HistoricalShift {
  return "historical" in closure && closure.historical;
}

export function cashRegisterTicketCode(closure: CashRegisterTicket) {
  return isHistoricalCashTicket(closure) ? String(closure.number) : closure.id.slice(-8).toUpperCase();
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);
}

function amount(value: number | null | undefined) {
  return value == null ? "Sin dato" : amounts.format(value);
}

function paymentRows(totals: CashRegisterClosure["paymentTotals"]): Row[] {
  return Object.entries(CASH_REGISTER_PAYMENT_LABELS).map(([key, label]) => [label, amount(totals[key as keyof typeof totals])]);
}

export function cashRegisterTicketPayments(closure: CashRegisterTicket) {
  if (isHistoricalCashTicket(closure)) return closure.payments ?? [];
  return Object.entries(CASH_REGISTER_PAYMENT_LABELS).map(([code, label]) => ({
    code, label, amount: closure.paymentTotals[code as keyof typeof closure.paymentTotals] ?? 0,
  }));
}

export function cashRegisterPaymentNote(closure: CashRegisterTicket) {
  if (!isHistoricalCashTicket(closure)) return null;
  return closure.closedAt ? "Cobros asociados por operador y horario." : "Cobros asociados por operador y horario. Turno sin cierre.";
}

function buildTicket(closure: CashRegisterTicket) {
  const historical = isHistoricalCashTicket(closure);
  const title = closure.closedAt ? "Cierre de caja" : "Apertura de caja";
  const code = cashRegisterTicketCode(closure);
  const shiftRows: Row[] = [
    ["Apertura", dateTime.format(new Date(closure.openedAt))],
    ["Cierre", closure.closedAt ? dateTime.format(new Date(closure.closedAt)) : "Sin cierre registrado"],
  ];
  const totals: Section = { rows: [["Apertura de caja", amount(closure.openingCash)]] };
  if (closure.closedAt) totals.rows.push(["Importe registrado al cierre", amount(closure.actualCash)]);

  const payments = cashRegisterTicketPayments(closure);
  const paymentSection: Section = {
    title: "Totales por medio de pago",
    rows: payments.length ? payments.map(payment => [payment.label, amount(payment.amount)]) : [["Cobros", "Sin registros asociados"]],
  };

  if (historical) {
    const note = cashRegisterPaymentNote(closure);
    if (note) paymentSection.rows.push(["Fuente", note]);
    shiftRows.push(["Operador", closure.operator || "Sin dato"]);
    return { title, code, sections: [{ rows: shiftRows }, totals, paymentSection] };
  }

  shiftRows.push(["Abierta por", closure.openedBy?.name ?? "Sin dato"], ["Cerrada por", closure.closedBy?.name ?? "Sin dato"]);
  totals.rows.splice(0, 0, ["Transacciones", String(closure.salesCount)], ["Total vendido", amount(closure.salesTotal)]);
  if (closure.closedAt) totals.rows.push(["Efectivo esperado", amount(closure.expectedCash)], ["Diferencia de efectivo", amount(closure.difference)]);
  return {
    title, code, sections: [
      { rows: shiftRows },
      totals,
      paymentSection,
      { title: "Egresos proveedores", rows: paymentRows(closure.supplierPaymentTotals) },
    ] satisfies Section[],
  };
}

function layoutPdf(closure: CashRegisterTicket) {
  const { title, code, sections } = buildTicket(closure);
  const measure = new jsPDF({ unit: "mm" });
  measure.setFont("courier", "bold");
  const lines: { text: string; x: number; y: number; size: number; align: "left" | "center" | "right" }[] = [];
  const dividers: number[] = [];
  let y = 8;
  const center = (text: string, size: number) => {
    lines.push({ text, x: width / 2, y, size, align: "center" });
    y += size >= 12 ? 6 : 4.5;
  };
  center(brand, 16);
  center(title.toUpperCase(), 11);
  center(`Sesión #${code}`, 9);

  for (const section of sections) {
    dividers.push(y - 2);
    y += 3;
    if (section.title) center(section.title.toUpperCase(), 8);
    measure.setFontSize(8);
    for (const [label, value] of section.rows) {
      const valueWidth = Math.min(maxValueWidth, measure.getTextWidth(value));
      const left = measure.splitTextToSize(label, contentWidth - valueWidth - 2) as string[];
      const right = measure.splitTextToSize(value, maxValueWidth) as string[];
      const count = Math.max(left.length, right.length);
      left.forEach((text, i) => lines.push({ text, x: margin, y: y + i * 4, size: 8, align: "left" }));
      right.forEach((text, i) => lines.push({ text, x: width - margin, y: y + i * 4, size: 8, align: "right" }));
      y += count * 4;
    }
    y += 2;
  }
  dividers.push(y - 2);
  y += 3;
  center(brand, 12);
  return { lines, dividers, height: Math.ceil(y + 10) };
}

export function buildCashRegisterClosureReceiptHtml(closure: CashRegisterTicket) {
  const { title, code, sections } = buildTicket(closure);
  return `<!doctype html>
<html lang="es-AR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} ${escapeHtml(code)}</title>
<style>
  * { box-sizing:border-box }
  body { margin:0; background:#fff; color:#111; font: bold 8pt/1.3 "Courier New",monospace; }
  main { width:${width}mm; padding:5mm ${margin}mm 10mm; margin:auto; }
  header, footer, h3 { text-align:center; }
  h1, h2, h3, p { margin:0 0 1mm; }
  h1 { font-size:16pt; }
  h2 { font-size:11pt; text-transform:uppercase; }
  h3 { font-size:9pt; text-transform:uppercase; }
  section, footer { border-top:1px dashed #111; margin-top:2mm; padding-top:2mm; }
  .row { display:flex; justify-content:space-between; gap:2mm; margin-bottom:1mm; overflow-wrap:anywhere; }
  .row span { min-width:0; }
  .value { flex:none; max-width:52%; text-align:right; }
  footer { font-size:12pt; }
  @page { margin:0; }
  @media print { main { max-width:none; margin:0; } }
</style></head>
<body><main aria-label="Ticket de caja">
<header><h1>${brand}</h1><h2>${title}</h2><p>Sesión #${escapeHtml(code)}</p></header>
${sections.map(section => `<section>${section.title ? `<h3>${section.title}</h3>` : ""}${section.rows.map(([label, value]) =>
  `<div class="row"><span>${escapeHtml(label)}</span><span class="value">${escapeHtml(value)}</span></div>`).join("")}</section>`).join("")}
<footer>${brand}</footer>
</main>${thermalPageSizingScript}</body></html>`;
}

export function buildCashRegisterClosureReceiptPdf(closure: CashRegisterTicket) {
  const { height, lines, dividers } = layoutPdf(closure);
  const doc = new jsPDF({ unit: "mm", format: [width, height], orientation: "portrait" });
  doc.setFont("courier", "bold");
  doc.setLineDashPattern([1, 1], 0);
  for (const y of dividers) doc.line(margin, y, margin + contentWidth, y);
  for (const line of lines) {
    doc.setFontSize(line.size);
    doc.text(line.text, line.x, line.y, { align: line.align });
  }
  return doc;
}

export function downloadCashRegisterClosureReceiptPdf(closure: CashRegisterTicket) {
  buildCashRegisterClosureReceiptPdf(closure).save(`ticket-caja-${cashRegisterTicketCode(closure)}.pdf`);
}

export function buildCashRegisterClosureThermalRaster(closure: CashRegisterTicket) {
  const { height, lines, dividers } = layoutPdf(closure);
  const dotsPerMm = 8;
  const headWidth = 384;
  const rowBytes = headWidth / 8;
  const rows = Math.ceil(height * dotsPerMm);
  if (rows > 40_000) throw new Error("El ticket supera el largo admitido por la impresión térmica.");
  const raster = new Uint8Array(rows * rowBytes);
  const canvas = document.createElement("canvas");
  canvas.width = headWidth;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("No se pudo preparar la imagen del ticket.");
  const offset = (width - headWidth / dotsPerMm) / 2;
  for (let top = 0; top < rows; top += 512) {
    const stripeHeight = Math.min(512, rows - top);
    canvas.height = stripeHeight;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, headWidth, stripeHeight);
    context.setTransform(dotsPerMm, 0, 0, dotsPerMm, -offset * dotsPerMm, -top);
    context.fillStyle = "#000";
    context.strokeStyle = "#000";
    context.lineWidth = 0.2;
    context.setLineDash([1, 1]);
    for (const y of dividers) {
      context.beginPath();
      context.moveTo(margin, y);
      context.lineTo(margin + contentWidth, y);
      context.stroke();
    }
    for (const line of lines) {
      context.font = `bold ${line.size * 25.4 / 72}px "Courier New", monospace`;
      context.textAlign = line.align;
      context.fillText(line.text, line.x, line.y);
    }
    const pixels = context.getImageData(0, 0, headWidth, stripeHeight).data;
    for (let row = 0; row < stripeHeight; row++) {
      for (let column = 0; column < headWidth; column++) {
        if (pixels[(row * headWidth + column) * 4] < 180) raster[(top + row) * rowBytes + (column >> 3)] |= 0x80 >> (column % 8);
      }
    }
  }
  return raster;
}
