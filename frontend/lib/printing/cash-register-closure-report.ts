"use client";

import { jsPDF } from "jspdf";

import type { CashRegisterClosureDetail } from "@/lib/api/types";
import { cashRegisterMovements, cashRegisterSaleItems, cashRegisterSalesNote, formatCashRegisterDate } from "@/lib/cash-register-detail";
import { cashRegisterTicketCode, cashRegisterTicketPayments } from "@/lib/printing/cash-register-closure-receipt";
import { formatCurrency } from "@/lib/utils";

type ReportTable = {
  title: string;
  columns: Array<{ label: string; width: number; align?: "right" }>;
  rows: string[][];
  total?: number;
  note?: string;
};

const reportTitle = "Informe de cierre de caja";
const brand = "Milan";
const pageWidth = 210;
const margin = 14;
const tableWidth = pageWidth - margin * 2;
const pageContentTop = 33;
const tableHeadingHeight = 13.5;

function amount(value: number | null) {
  return value == null ? "Sin dato" : formatCurrency(value);
}

function reportTables(closure: CashRegisterClosureDetail): ReportTable[] {
  return [
    {
      title: "Resumen de caja",
      columns: [{ label: "Concepto", width: 52 }, { label: "Valor", width: 39 },
        { label: "Concepto", width: 52 }, { label: "Valor", width: 39 }],
      rows: [
        ["Apertura", formatCashRegisterDate(closure.openedAt), "Cierre", closure.closedAt ? formatCashRegisterDate(closure.closedAt) : "Sin cierre registrado"],
        ["Abierta por", closure.openedBy?.name ?? "Sin dato", "Cerrada por", closure.closedBy?.name ?? "Sin dato"],
        ["Efectivo inicial", amount(closure.openingCash), "Efectivo esperado", amount(closure.expectedCash)],
        ["Importe registrado al cierre", amount(closure.actualCash), "Diferencia de efectivo", amount(closure.difference)],
        ["Cantidad de ventas", String(closure.salesCount), "Total vendido", amount(closure.salesTotal)],
      ],
    },
    {
      title: "Totales por medio de pago",
      columns: [{ label: "Medio", width: 88 }, { label: "Ingresos", width: 47, align: "right" },
        { label: "Egresos", width: 47, align: "right" }],
      rows: cashRegisterTicketPayments(closure).map(payment => [
        payment.label, amount(payment.amount), amount(closure.supplierPaymentTotals[payment.code as keyof CashRegisterClosureDetail["supplierPaymentTotals"]]),
      ]),
    },
    {
      title: "Ventas",
      columns: [{ label: "Producto", width: 62 }, { label: "ID de venta", width: 49 },
        { label: "Cant.", width: 13, align: "right" }, { label: "Precio unitario", width: 29, align: "right" },
        { label: "Subtotal", width: 29, align: "right" }],
      rows: cashRegisterSaleItems(closure).map(item => [
        item.name, [item.saleId, formatCashRegisterDate(item.date), item.customerName].filter(Boolean).join("\n"),
        String(item.quantity), amount(item.price), amount(item.total),
      ]),
      total: closure.salesTotal,
      note: cashRegisterSalesNote(closure),
    },
    ...cashRegisterMovements(closure).map(section => ({
      title: section.title,
      columns: [{ label: section.description, width: 71 }, { label: "Fecha y hora", width: 32 },
        { label: "Medio de pago", width: 49 }, { label: "Importe", width: 30, align: "right" as const }],
      rows: section.rows.map(row => [
        row.detail ? `${row.title}\n${row.detail}` : row.title,
        formatCashRegisterDate(row.date), row.payment, amount(row.amount),
      ]),
      total: section.total,
    })),
  ];
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character] ?? character);
}

export function buildCashRegisterClosureReportHtml(closure: CashRegisterClosureDetail) {
  const code = escapeHtml(cashRegisterTicketCode(closure));
  return `<!doctype html>
<html lang="es-AR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${reportTitle} #${code}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; color: #172233; font: 10pt/1.35 Arial, sans-serif; }
  main { max-width: 210mm; margin: auto; padding: 16px; }
  header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 6px; }
  h1 { margin: 0; font-size: 20pt; }
  header strong { color: #2c3a47; }
  header p { flex-basis: 100%; margin: 0 0 12px; color: #475569; }
  table { width: 100%; table-layout: fixed; border-collapse: collapse; margin-bottom: 12px; font-size: 9pt; }
  thead { display: table-header-group; }
  th, td { text-align: left; vertical-align: top; border-bottom: 1px solid #d6dce2; padding: 5px; white-space: pre-wrap; overflow-wrap: anywhere; }
  th { background: #e7edf2; color: #172233; }
  .section { background: #2c3a47; color: white; }
  .total { float: right; }
  .right { text-align: right; }
  .table-note { margin: -6px 0 12px; font-size: 9pt; color: #475569; }
  tr { break-inside: avoid; }
  @page { size: A4 portrait; margin: 14mm; }
  @media print { main { max-width: none; padding: 0; } * { print-color-adjust: exact; -webkit-print-color-adjust: exact; } }
  @media screen and (max-width: 450px) { main { padding: 8px; } h1 { font-size: 15pt; } table { font-size: 8pt; } th, td { padding: 3px; } }
</style></head>
<body><main>
  <header><h1>${reportTitle}</h1><strong>${brand}</strong><p>Sesión #${code}</p></header>
  ${reportTables(closure).map(({ title, columns, rows, total, note }) => `<table aria-label="${title}">
    <colgroup>${columns.map(column => `<col style="width:${column.width / tableWidth * 100}%">`).join("")}</colgroup>
    <thead><tr><th class="section" colspan="${columns.length}">${title}${total == null ? "" : `<span class="total">${escapeHtml(amount(total))}</span>`}</th></tr>
    <tr>${columns.map(column => `<th class="${column.align ?? ""}" scope="col">${column.label}</th>`).join("")}</tr></thead>
    <tbody>${rows.length ? rows.map(row => `<tr>${row.map((value, index) => `<td class="${columns[index].align ?? ""}">${escapeHtml(value)}</td>`).join("")}</tr>`).join("")
      : `<tr><td colspan="${columns.length}">Sin movimientos registrados.</td></tr>`}</tbody>
  </table>${note ? `<p class="table-note">${escapeHtml(note)}</p>` : ""}`).join("")}
</main></body></html>`;
}

export function buildCashRegisterClosureReportPdf(closure: CashRegisterClosureDetail) {
  const doc = new jsPDF({ format: "a4", unit: "mm" });
  const code = cashRegisterTicketCode(closure);
  const pageBottom = doc.internal.pageSize.getHeight() - 16;
  const rightEdge = pageWidth - margin;
  const lineHeight = 4.1;
  const rowPadding = 4;
  let y = margin;

  function pageHeader() {
    doc.setFont("helvetica", "bold").setFontSize(20).setTextColor("#172233");
    doc.text(reportTitle, margin, 20);
    doc.setFontSize(12);
    doc.text(brand, rightEdge, 20, { align: "right" });
    doc.setFont("helvetica", "normal").setFontSize(10).setTextColor("#475569");
    doc.text(`Sesión #${code}`, margin, 26);
    y = pageContentTop;
  }

  function tableHeader(table: ReportTable) {
    doc.setFillColor("#2c3a47").rect(margin, y, tableWidth, 7, "F");
    doc.setFont("helvetica", "bold").setFontSize(10).setTextColor("#ffffff");
    doc.text(table.title, margin + 2, y + 4.7);
    if (table.total != null) doc.text(amount(table.total), rightEdge - 2, y + 4.7, { align: "right" });
    y += 7;
    doc.setFillColor("#e7edf2").rect(margin, y, tableWidth, 6.5, "F");
    doc.setFontSize(8.5).setTextColor("#172233");
    let x = margin;
    for (const column of table.columns) {
      doc.text(column.label, x + (column.align ? column.width - 2 : 2), y + 4.4, { align: column.align ?? "left" });
      x += column.width;
    }
    y += 6.5;
  }

  pageHeader();
  const pageLineCapacity = Math.floor((pageBottom - pageContentTop - tableHeadingHeight - rowPadding) / lineHeight);
  for (const table of reportTables(closure)) {
    doc.setFont("helvetica", "normal").setFontSize(9);
    const rows = (table.rows.length ? table.rows : [["Sin movimientos registrados."]]).map(row => {
      const lines = row.map((value, index) => doc.splitTextToSize(value.replace(/\u00a0/g, " "), table.columns[index].width - 4) as string[]);
      return { lines, lineCount: Math.max(1, ...lines.map(cell => cell.length)) };
    });
    const firstRowLines = rows[0].lineCount;
    const firstRowHeight = (firstRowLines <= pageLineCapacity ? firstRowLines : 1) * lineHeight + rowPadding;
    if (y + tableHeadingHeight + firstRowHeight > pageBottom) {
      doc.addPage();
      pageHeader();
    }
    tableHeader(table);
    for (const { lines, lineCount } of rows) {
      let offset = 0;
      while (offset < lineCount) {
        const remainingLines = lineCount - offset;
        const requiredLines = remainingLines <= pageLineCapacity ? remainingLines : 1;
        if (y + rowPadding + requiredLines * lineHeight > pageBottom) {
          doc.addPage();
          pageHeader();
          tableHeader(table);
        }
        const visibleLines = Math.min(lineCount - offset, Math.floor((pageBottom - y - rowPadding) / lineHeight));
        let x = margin;
        doc.setFont("helvetica", "normal").setFontSize(9).setTextColor("#172233");
        lines.forEach((cell, index) => {
          const column = table.columns[index];
          const text = cell.slice(offset, offset + visibleLines);
          if (text.length) {
            doc.text(text, x + (column.align ? column.width - 2 : 2), y + 4.5, {
              align: column.align ?? "left", lineHeightFactor: lineHeight / (9 * 25.4 / 72),
            });
          }
          x += column.width;
        });
        offset += visibleLines;
        y += visibleLines * lineHeight + rowPadding;
        doc.setDrawColor("#d6dce2").line(margin, y, rightEdge, y);
      }
    }
    if (table.note) {
      doc.setFont("helvetica", "normal").setFontSize(8).setTextColor("#475569");
      const lines = doc.splitTextToSize(table.note, tableWidth);
      if (y + 4 + lines.length * lineHeight > pageBottom) {
        doc.addPage();
        pageHeader();
        doc.setFont("helvetica", "normal").setFontSize(8).setTextColor("#475569");
      }
      doc.text(lines, margin, y + 4);
      y += lines.length * lineHeight + 2;
    }
    y += 7;
  }

  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page++) {
    doc.setPage(page).setFont("helvetica", "normal").setFontSize(8).setTextColor("#475569");
    doc.text(`Página ${page} de ${pageCount}`, rightEdge, pageBottom + 7, { align: "right" });
  }
  return doc;
}

export function downloadCashRegisterClosureReportPdf(closure: CashRegisterClosureDetail) {
  buildCashRegisterClosureReportPdf(closure).save(`informe-cierre-caja-${cashRegisterTicketCode(closure)}.pdf`);
}
