import { jsPDF } from "jspdf";

export type MonthlySalesReport = {
  from: string;
  to: string;
  sales: {
    createdAt: string;
    ticketNumber: number | null;
    salesPoint: string;
    invoicePoint: number | null;
    invoiceNumber: number | null;
    name: string;
    total: number;
    method: string;
  }[];
};

const methods: Record<string, string> = {
  cash: "Caja", transfer: "Transferencia", credit_card: "Crédito",
  debit_card: "Débito", mixed: "Mixto", account: "A cuenta",
};
const date = new Intl.DateTimeFormat("es-AR", {
  day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Argentina/Buenos_Aires",
});
const amount = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (iso: string) => iso.split("-").reverse().join("/");
const number = (n: number) => String(n).padStart(8, "0");

export function buildMonthlySalesPdf(report: MonthlySalesReport) {
  const pdf = new jsPDF({ format: "a4", unit: "mm", orientation: "portrait" });
  const title = "Listado de Caja";
  pdf.setProperties({ title: "Ventas del mes · Clientes Saphirus" });
  function header() {
    pdf.setFont("helvetica", "bold").setFontSize(13).text("Milán", 10, 14);
    pdf.setFont("helvetica", "normal").setFontSize(9).text("Hoja " + pdf.getNumberOfPages(), 200, 14, { align: "right" });
    pdf.setFont("helvetica", "bold").setFontSize(15).text(title, 10, 22);
    pdf.line(10, 23, 10 + pdf.getTextWidth(title), 23);
    pdf.setFontSize(10).text("Clientes Saphirus", 200, 22, { align: "right" });
    pdf.setFont("helvetica", "normal").text("Desde   " + day(report.from), 10, 30)
      .text("Hasta   " + day(report.to), 67, 30).text("Usuario  <Todos>", 124, 30);
    pdf.setFont("helvetica", "bold").setFontSize(9).text("MONEDA: Peso Arg", 10, 37);
    pdf.setFontSize(8).text("Fecha", 10, 43).text("Recibo", 29, 43).text("Factura", 53, 43)
      .text("Nombre", 78, 43).text("Importe", 140, 43, { align: "right" })
      .text("Banco/Tarj.", 142, 43).text("Número", 162, 43).text("Fecha", 182, 43);
    pdf.line(10, 44.5, 200, 44.5);
    pdf.setFont("helvetica", "normal").setFontSize(8);
    return 49;
  }

  let y = header();
  for (const sale of report.sales) {
    const lines: string[] = pdf.splitTextToSize(sale.name.replace(/\s+/g, " ").trim() || "Cliente", 37);
    const height = 5.5 + (lines.length - 1) * 3.5;
    if (y + height > 289) {
      pdf.addPage();
      y = header();
    }
    const when = date.format(new Date(sale.createdAt));
    const ticket = sale.ticketNumber == null ? "-" : number(sale.ticketNumber);
    const receipt = sale.ticketNumber == null ? "-" : sale.salesPoint.padStart(4, "0") + ticket;
    const invoice = sale.invoiceNumber == null ? "-" :
      String(sale.invoicePoint ?? sale.salesPoint).padStart(4, "0") + number(sale.invoiceNumber);
    pdf.text(when, 10, y).text(receipt, 29, y).text(invoice, 53, y).text(lines, 78, y)
      .text(amount.format(sale.total), 140, y, { align: "right" })
      .text(methods[sale.method] ?? "-", 142, y).text(ticket, 162, y).text(when, 182, y);
    y += height;
  }
  return { pdf, fileName: `ventas-saphirus-${report.from}-al-${report.to}.pdf` };
}
