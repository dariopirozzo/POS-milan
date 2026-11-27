import { jsPDF } from "jspdf";

import type { SaleDetail } from "@/lib/api";
import { formatCurrency } from "@/lib/utils";

type DeliveryNoteOptions = {
  printWindow?: Window | null;
};

const PAGE_MARGIN = 18;
const PAGE_WIDTH = 210;
const CONTENT_WIDTH = PAGE_WIDTH - PAGE_MARGIN * 2;

function dateLabel(value: string) {
  return new Date(value).toLocaleDateString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "America/Argentina/Buenos_Aires",
  });
}

function documentLabel(sale: SaleDetail) {
  if (!sale.fiscalInvoice) return null;
  const letter = sale.fiscalInvoice.voucherType === 1
    ? "A"
    : sale.fiscalInvoice.voucherType === 6
      ? "B"
      : sale.fiscalInvoice.voucherType === 11
        ? "C"
        : String(sale.fiscalInvoice.voucherType);
  return `Factura ${letter} ${String(sale.fiscalInvoice.voucherNumber).padStart(8, "0")}`;
}

function openPreview(url: string, printWindow?: Window | null) {
  const target = printWindow && !printWindow.closed ? printWindow : window.open("", "_blank");
  if (!target) return false;
  target.location.href = url;
  target.focus();
  return true;
}

export function prepareDeliveryNotePrintWindow() {
  return window.open("", "_blank", "noopener,noreferrer,width=960,height=720");
}

export async function printDeliveryNote(sale: SaleDetail, options?: DeliveryNoteOptions) {
  const payload = (sale.ticketPayload ?? {}) as {
    businessName?: string;
    businessAddress?: string;
    businessCuil?: string | null;
  };
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const pageHeight = 297;
  const right = PAGE_WIDTH - PAGE_MARGIN;
  const footerY = pageHeight - 22;
  let y = 18;
  const remittanceNumber = String(sale.ticketNumber ?? sale.id.slice(-6)).padStart(8, "0");
  const invoice = documentLabel(sale);

  const line = (from: number, to: number, yPosition: number, color = 170) => {
    pdf.setDrawColor(color);
    pdf.line(from, yPosition, to, yPosition);
  };
  const text = (value: string, x: number, yPosition: number, options?: {
    size?: number;
    bold?: boolean;
    align?: "left" | "center" | "right";
  }) => {
    pdf.setFont("helvetica", options?.bold ? "bold" : "normal");
    pdf.setFontSize(options?.size ?? 10);
    pdf.text(value, x, yPosition, { align: options?.align ?? "left" });
  };

  pdf.setTextColor(47, 39, 33);
  text(payload.businessName ?? "Milan", PAGE_MARGIN, y, { size: 22, bold: true });
  text("REMITO", right, y, { size: 18, bold: true, align: "right" });
  y += 7;
  text(payload.businessAddress ?? "", PAGE_MARGIN, y, { size: 10 });
  text(`N.º ${remittanceNumber}`, right, y, { size: 12, bold: true, align: "right" });
  y += 5;
  if (payload.businessCuil) text(`CUIT: ${payload.businessCuil}`, PAGE_MARGIN, y, { size: 9 });
  y += 4;
  text(`Fecha: ${dateLabel(sale.createdAt)}`, right, y, { size: 10, align: "right" });
  y += 9;
  line(PAGE_MARGIN, right, y);
  y += 8;

  pdf.setFillColor(247, 245, 241);
  pdf.roundedRect(PAGE_MARGIN, y, CONTENT_WIDTH, 34, 2, 2, "F");
  text("DESTINATARIO", PAGE_MARGIN + 5, y + 7, { size: 9, bold: true });
  text(sale.customer?.name ?? "Consumidor final", PAGE_MARGIN + 5, y + 14, { size: 12, bold: true });
  if (sale.customer?.documentNumber) {
    text(`CUIT / DNI: ${sale.customer.documentNumber}`, PAGE_MARGIN + 5, y + 20, { size: 10 });
  }
  if (sale.customer?.address) {
    text(`Domicilio: ${sale.customer.address}`, PAGE_MARGIN + 5, y + 27, { size: 10 });
  }
  y += 43;

  const tableTop = y;
  const columns = {
    quantity: PAGE_MARGIN + 5,
    description: PAGE_MARGIN + 28,
    unitPrice: right - 48,
    amount: right - 5,
  };
  pdf.setFillColor(59, 42, 33);
  pdf.rect(PAGE_MARGIN, y, CONTENT_WIDTH, 11, "F");
  pdf.setTextColor(255, 255, 255);
  text("CANT.", columns.quantity, y + 7, { size: 9, bold: true });
  text("DESCRIPCIÓN", columns.description, y + 7, { size: 9, bold: true });
  text("PRECIO UNIT.", columns.unitPrice, y + 7, { size: 9, bold: true, align: "right" });
  text("IMPORTE", columns.amount, y + 7, { size: 9, bold: true, align: "right" });
  pdf.setTextColor(47, 39, 33);
  y += 11;

  const addPageHeader = () => {
    pdf.addPage();
    y = 18;
    text(`${payload.businessName ?? "Milan"} · Remito ${remittanceNumber} (continuación)`, PAGE_MARGIN, y, {
      size: 11,
      bold: true,
    });
    y += 10;
    pdf.setFillColor(59, 42, 33);
    pdf.rect(PAGE_MARGIN, y, CONTENT_WIDTH, 11, "F");
    pdf.setTextColor(255, 255, 255);
    text("CANT.", columns.quantity, y + 7, { size: 9, bold: true });
    text("DESCRIPCIÓN", columns.description, y + 7, { size: 9, bold: true });
    text("PRECIO UNIT.", columns.unitPrice, y + 7, { size: 9, bold: true, align: "right" });
    text("IMPORTE", columns.amount, y + 7, { size: 9, bold: true, align: "right" });
    pdf.setTextColor(47, 39, 33);
    y += 11;
  };

  for (const item of sale.items) {
    const description = `${item.name}${item.barcode ? ` · ${item.barcode}` : ""}`;
    const lines = pdf.splitTextToSize(description, 84) as string[];
    const rowHeight = Math.max(11, lines.length * 5 + 6);
    if (y + rowHeight > footerY - 47) addPageHeader();
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9.5);
    pdf.text(String(item.quantity), columns.quantity, y + 7);
    pdf.text(lines, columns.description, y + 7);
    pdf.text(formatCurrency(item.price), columns.unitPrice, y + 7, { align: "right" });
    pdf.text(formatCurrency(item.total), columns.amount, y + 7, { align: "right" });
    line(PAGE_MARGIN, right, y + rowHeight, 220);
    y += rowHeight;
  }

  if (y > footerY - 47) addPageHeader();
  y = Math.max(y, tableTop + 75);
  line(PAGE_MARGIN, right, y);
  y += 8;
  if (invoice) text(`Comprobante asociado: ${invoice}`, PAGE_MARGIN, y, { size: 9 });
  const totalAmount = formatCurrency(sale.total);
  const totalBoxY = y - 3;
  pdf.setFillColor(246, 244, 240);
  pdf.roundedRect(right - 105, totalBoxY - 1, 105, 18, 2, 2, "F");
  text("TOTAL ENTREGADO", right - 100, totalBoxY + 8, { size: 10, bold: true });
  text(totalAmount, right - 5, totalBoxY + 8, { size: 13, bold: true, align: "right" });
  y = totalBoxY + 24;

  text("Observaciones", PAGE_MARGIN, y, { size: 9, bold: true });
  y += 5;
  line(PAGE_MARGIN, right, y, 200);
  line(PAGE_MARGIN, right, y + 8, 230);
  y += 18;
  const blob = pdf.output("blob");
  const url = URL.createObjectURL(blob);
  const opened = openPreview(url, options?.printWindow);
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  if (!opened) {
    const link = document.createElement("a");
    link.href = url;
    link.download = `remito-${remittanceNumber}.pdf`;
    link.click();
  }
  return opened;
}
