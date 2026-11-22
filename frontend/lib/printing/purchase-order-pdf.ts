"use client";

import { jsPDF } from "jspdf";

export type PurchaseOrderPdfInput = {
  orderNumber: string;
  date: string | Date;
  supplier: {
    name: string;
    address?: string;
    phone?: string;
    email?: string;
    documentNumber?: string;
  };
  business: {
    name: string;
    address?: string;
    cuil?: string;
    email?: string;
  };
  items: Array<{
    description: string;
    barcode?: string;
    quantity: number;
    unitCost: number;
  }>;
  notes?: string;
  total: number;
};

function formatCurrencyAmount(value: number) {
  return `$ ${new Intl.NumberFormat("es-AR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value)}`;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDate(value: string | Date) {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value) && !value.includes("T")) {
    return value.slice(0, 10).split("-").reverse().join("/");
  }
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(value));
}

export function buildPurchaseOrderHtml(data: PurchaseOrderPdfInput, title = "Orden de compra") {
  const vendorLines = [
    data.supplier.name,
    data.supplier.address || undefined,
    data.supplier.phone ? `Tel: ${data.supplier.phone}` : undefined,
    data.supplier.email || (data.supplier.documentNumber ? `CUIT/Doc: ${data.supplier.documentNumber}` : undefined),
  ].filter((line): line is string => Boolean(line && line.trim()));

  const clientLines = [
    data.business.name || "Milan",
    data.business.address || undefined,
    data.business.cuil ? `CUIT/CUIL: ${data.business.cuil}` : undefined,
    data.business.email || undefined,
  ].filter((line): line is string => Boolean(line && line.trim()));

  const rowsHtml = data.items
    .map((item, idx) => {
      return `<tr>
        <td class="center">${idx + 1}</td>
        <td>${escapeHtml(item.barcode || "—")}</td>
        <td>${escapeHtml(item.description)}</td>
        <td class="center">${item.quantity}</td>
        <td class="right">${escapeHtml(formatCurrencyAmount(item.unitCost))}</td>
        <td class="right">${escapeHtml(formatCurrencyAmount(item.quantity * item.unitCost))}</td>
      </tr>`;
    })
    .join("");

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; margin: 14px; font-size: 11px; }
  .header { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; margin-bottom: 14px; }
  .title { font-size: 20px; font-weight: 700; color: #2c3a47; margin: 0; }
  .biz { text-align: right; font-size: 10px; color: #475569; line-height: 1.4; }
  .biz strong { color: #1e293b; font-size: 11px; display: block; }
  .meta { display: flex; justify-content: space-between; gap: 12px; margin-bottom: 12px; font-size: 11px; }
  .bar { background: #2c3a47; color: #fff; font-weight: 700; font-size: 10px; padding: 5px 8px; letter-spacing: 0.04em; }
  .parties-bar { display: grid; grid-template-columns: 1fr 1fr; }
  .parties-body { display: grid; grid-template-columns: 1fr 1fr; border: 1px solid #94a3b8; border-top: 0; padding: 8px; gap: 12px; margin-bottom: 12px; }
  .party-line { margin: 2px 0; }
  .party-line:first-child { font-weight: 700; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
  th, td { border: 1px solid #94a3b8; padding: 5px 6px; font-size: 10px; overflow-wrap: anywhere; }
  thead th { background: #d6dce2; font-weight: 700; text-align: left; }
  .center { text-align: center; }
  .right { text-align: right; }
  .summary-label { text-align: right; font-weight: 700; }
  .summary-total { background: #d6dce2; font-weight: 700; }
  .notes { border: 1px solid #94a3b8; border-top: 0; padding: 8px; min-height: 44px; white-space: pre-wrap; }
  @media print { body { margin: 8mm; } }
</style>
</head>
<body>
  <div class="header">
    <h1 class="title">${escapeHtml(title)}</h1>
    <div class="biz">${clientLines.map((line, i) => (i === 0 ? `<strong>${escapeHtml(line)}</strong>` : `<div>${escapeHtml(line)}</div>`)).join("")}</div>
  </div>
  <div class="meta">
    <div><strong>N.º de orden:</strong> [${escapeHtml(data.orderNumber)}]</div>
    <div><strong>Fecha:</strong> ${escapeHtml(formatDate(data.date))}</div>
  </div>
  <div class="bar parties-bar"><div>VENDEDOR</div><div>CLIENTE</div></div>
  <div class="parties-body">
    <div>${vendorLines.map((line) => `<div class="party-line">${escapeHtml(line)}</div>`).join("")}</div>
    <div>${clientLines.map((line) => `<div class="party-line">${escapeHtml(line)}</div>`).join("")}</div>
  </div>
  <div class="bar">PRODUCTO O SERVICIO</div>
  <table>
    <thead>
      <tr>
        <th class="center" style="width:32px">N.º</th>
        <th style="width:90px">CÓDIGO</th>
        <th>PRODUCTO</th>
        <th class="center" style="width:64px">CANTIDAD</th>
        <th class="right" style="width:82px">COSTO UNIT.</th>
        <th class="right" style="width:82px">TOTAL</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || `<tr><td colspan="6" class="center">Sin renglones detallados</td></tr>`}
      <tr><td colspan="4"></td><td class="summary-label">SUBTOTAL</td><td class="right">${escapeHtml(formatCurrencyAmount(data.total))}</td></tr>
      <tr><td colspan="4"></td><td class="summary-label">IMPUESTO</td><td class="right">0 %</td></tr>
      <tr><td colspan="4"></td><td class="summary-label">ENVÍO</td><td class="right">${escapeHtml(formatCurrencyAmount(0))}</td></tr>
      <tr class="summary-total"><td colspan="4"></td><td class="summary-label">TOTAL</td><td class="right">${escapeHtml(formatCurrencyAmount(data.total))}</td></tr>
    </tbody>
  </table>
  <div class="bar">COMENTARIOS O INSTRUCCIONES ESPECIALES</div>
  <div class="notes">${data.notes?.trim() ? escapeHtml(data.notes.trim()) : ""}</div>
</body>
</html>`;
}

export function buildPurchaseOrderPdf(data: PurchaseOrderPdfInput) {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = 210;
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;
  const headerDark: [number, number, number] = [44, 58, 71];
  const subHeaderLight: [number, number, number] = [214, 220, 226];
  const borderGray: [number, number, number] = [148, 163, 184];

  let y = 18;

  // Header: Title left + Business info right
  doc.setFont("helvetica", "bold");
  doc.setFontSize(26);
  doc.setTextColor(headerDark[0], headerDark[1], headerDark[2]);
  doc.text("Orden de compra", margin, y + 4);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  const rightX = margin + contentWidth;
  doc.text(data.business.name || "Milan", rightX, y - 2, { align: "right" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  let headerRightY = y + 2.5;
  if (data.business.address) {
    doc.text(data.business.address, rightX, headerRightY, { align: "right" });
    headerRightY += 4;
  }
  if (data.business.cuil) {
    doc.text(`CUIT/CUIL: ${data.business.cuil}`, rightX, headerRightY, { align: "right" });
    headerRightY += 4;
  }
  if (data.business.email) {
    doc.text(data.business.email, rightX, headerRightY, { align: "right" });
  }

  y = Math.max(y + 16, headerRightY + 8);

  // Order number & Date row
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text("N.º de orden de compra:", margin, y);
  doc.setFont("helvetica", "normal");
  doc.text(`[${data.orderNumber}]`, margin + 45, y);

  doc.setFont("helvetica", "bold");
  doc.text("Fecha:", margin + 102, y);
  doc.setFont("helvetica", "normal");
  doc.text(formatDate(data.date), margin + 118, y);

  y += 8;

  // VENDEDOR & CLIENTE block
  const barHeight = 6.5;
  doc.setFillColor(headerDark[0], headerDark[1], headerDark[2]);
  doc.rect(margin, y, contentWidth, barHeight, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text("VENDEDOR", margin + 6, y + 4.5);
  doc.text("CLIENTE", margin + contentWidth / 2 + 6, y + 4.5);

  y += barHeight;

  const vendorLines = [
    data.supplier.name,
    data.supplier.address || undefined,
    data.supplier.phone ? `Tel: ${data.supplier.phone}` : undefined,
    data.supplier.email || (data.supplier.documentNumber ? `CUIT/Doc: ${data.supplier.documentNumber}` : undefined),
  ].filter((line): line is string => Boolean(line && line.trim()));

  const clientLines = [
    data.business.name || "Milan",
    data.business.address || undefined,
    data.business.cuil ? `CUIT/CUIL: ${data.business.cuil}` : undefined,
    data.business.email || undefined,
  ].filter((line): line is string => Boolean(line && line.trim()));

  const partyRowCount = Math.max(vendorLines.length, clientLines.length, 2);
  const partyBoxHeight = partyRowCount * 5 + 6;

  doc.setDrawColor(borderGray[0], borderGray[1], borderGray[2]);
  doc.setLineWidth(0.3);
  doc.rect(margin, y, contentWidth, partyBoxHeight);

  const halfWidth = contentWidth / 2;
  doc.setFontSize(8.5);
  vendorLines.forEach((line, index) => {
    doc.setFont("helvetica", index === 0 ? "bold" : "normal");
    doc.setTextColor(15, 23, 42);
    const clipped = doc.splitTextToSize(line, halfWidth - 10)[0] ?? line;
    doc.text(clipped, margin + 6, y + 5.5 + index * 5);
  });

  clientLines.forEach((line, index) => {
    doc.setFont("helvetica", index === 0 ? "bold" : "normal");
    doc.setTextColor(15, 23, 42);
    const clipped = doc.splitTextToSize(line, halfWidth - 10)[0] ?? line;
    doc.text(clipped, margin + halfWidth + 6, y + 5.5 + index * 5);
  });

  y += partyBoxHeight + 8;

  // PRODUCTO O SERVICIO table
  doc.setFillColor(headerDark[0], headerDark[1], headerDark[2]);
  doc.rect(margin, y, contentWidth, barHeight, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text("PRODUCTO O SERVICIO", margin + 6, y + 4.5);
  y += barHeight;

  const colWidths = [10, 29, 61, 22, 29, 29];
  const colX = colWidths.map((_, index) =>
    margin + colWidths.slice(0, index).reduce((sum, width) => sum + width, 0),
  );

  const subHeaderHeight = 8;
  const drawTableHeader = () => {
    doc.setDrawColor(borderGray[0], borderGray[1], borderGray[2]);
    doc.setFillColor(subHeaderLight[0], subHeaderLight[1], subHeaderLight[2]);
    doc.rect(margin, y, contentWidth, subHeaderHeight, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text("N.º", colX[0] + colWidths[0] / 2, y + 5.2, { align: "center" });
    doc.text("CÓDIGO", colX[1] + 2, y + 5.2);
    doc.text("PRODUCTO", colX[2] + 2, y + 5.2);
    doc.text("CANTIDAD", colX[3] + colWidths[3] / 2, y + 5.2, { align: "center" });
    doc.text("COSTO UNIT.", colX[4] + colWidths[4] / 2, y + 5.2, { align: "center" });
    doc.text("TOTAL", colX[5] + colWidths[5] / 2, y + 5.2, { align: "center" });
    for (let i = 1; i < colX.length; i++) {
      doc.line(colX[i], y, colX[i], y + subHeaderHeight);
    }
    y += subHeaderHeight;
  };
  drawTableHeader();

  const minRows = Math.max(12, data.items.length);
  const rowHeight = 6.2;

  for (let i = 0; i < minRows; i++) {
    const item = data.items[i];
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    const codeLines: string[] = item?.barcode ? doc.splitTextToSize(item.barcode, colWidths[1] - 4) : ["-"];
    const nameLines: string[] = item ? doc.splitTextToSize(item.description, colWidths[2] - 4) : [];
    const lineHeight = 3.5;
    const lineCount = Math.max(1, codeLines.length, nameLines.length);
    let offset = 0;
    while (offset < lineCount) {
      if (y + rowHeight > 250) {
        doc.addPage();
        y = 18;
        drawTableHeader();
      }
      const availableLines = Math.max(1, Math.floor((250 - y - 2.7) / lineHeight));
      const count = Math.min(lineCount - offset, availableLines);
      const height = Math.max(rowHeight, count * lineHeight + 2.7);
      doc.setDrawColor(borderGray[0], borderGray[1], borderGray[2]);
      doc.rect(margin, y, contentWidth, height);
      for (let c = 1; c < colX.length; c++) {
        doc.line(colX[c], y, colX[c], y + height);
      }
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(15, 23, 42);
      if (offset === 0) {
        doc.text(String(i + 1), colX[0] + colWidths[0] / 2, y + 4.3, { align: "center" });
        if (item) {
          doc.text(String(item.quantity), colX[3] + colWidths[3] / 2, y + 4.3, { align: "center" });
          doc.text(formatCurrencyAmount(item.unitCost), colX[4] + colWidths[4] - 2, y + 4.3, { align: "right" });
          doc.text(formatCurrencyAmount(item.quantity * item.unitCost), colX[5] + colWidths[5] - 2, y + 4.3, { align: "right" });
        }
      }
      if (item) {
        codeLines.slice(offset, offset + count).forEach((line, index) => doc.text(line, colX[1] + 2, y + 4.3 + index * lineHeight));
        nameLines.slice(offset, offset + count).forEach((line, index) => doc.text(line, colX[2] + 2, y + 4.3 + index * lineHeight));
      }
      y += height;
      offset += count;
    }
  }

  // Summary rows: SUBTOTAL, IMPUESTO, ENVÍO, TOTAL
  const summaryRows = [
    { label: "SUBTOTAL", value: formatCurrencyAmount(data.total), highlight: false },
    { label: "IMPUESTO", value: "0 %", highlight: false },
    { label: "ENVÍO", value: formatCurrencyAmount(0), highlight: false },
    { label: "TOTAL", value: formatCurrencyAmount(data.total), highlight: true },
  ];

  for (const summary of summaryRows) {
    if (y + rowHeight > 265) {
      doc.addPage();
      y = 18;
    }

    if (summary.highlight) {
      doc.setFillColor(subHeaderLight[0], subHeaderLight[1], subHeaderLight[2]);
      doc.rect(colX[4], y, colWidths[4] + colWidths[5], rowHeight, "F");
    }

    doc.setDrawColor(borderGray[0], borderGray[1], borderGray[2]);
    doc.rect(margin, y, contentWidth, rowHeight);
    for (let c = 1; c < colX.length; c++) {
      doc.line(colX[c], y, colX[c], y + rowHeight);
    }

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text(summary.label, colX[4] + colWidths[4] - 2, y + 4.3, { align: "right" });
    doc.text(summary.value, colX[5] + colWidths[5] - 2, y + 4.3, { align: "right" });
    y += rowHeight;
  }

  y += 8;
  if (y + 28 > 282) {
    doc.addPage();
    y = 18;
  }

  // COMENTARIOS O INSTRUCCIONES ESPECIALES
  doc.setFillColor(headerDark[0], headerDark[1], headerDark[2]);
  doc.rect(margin, y, contentWidth, barHeight, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text("COMENTARIOS O INSTRUCCIONES ESPECIALES", margin + 6, y + 4.5);
  y += barHeight;

  const notesBoxHeight = 24;
  doc.setDrawColor(borderGray[0], borderGray[1], borderGray[2]);
  doc.rect(margin, y, contentWidth, notesBoxHeight);
  if (data.notes?.trim()) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(30, 41, 59);
    const wrapped = doc.splitTextToSize(data.notes.trim(), contentWidth - 8);
    doc.text(wrapped.slice(0, 4), margin + 4, y + 5.5);
  }

  return doc;
}

export function downloadPurchaseOrderPdf(data: PurchaseOrderPdfInput) {
  buildPurchaseOrderPdf(data).save(`orden-compra-${data.orderNumber}.pdf`);
}
