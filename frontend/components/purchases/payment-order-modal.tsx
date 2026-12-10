"use client";

import { useMemo } from "react";
import { jsPDF } from "jspdf";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Modal, ModalPanel } from "@/components/ui/modal";
import { useSettings } from "@/lib/hooks/use-settings";
import { formatCurrency } from "@/lib/utils";

export type PaymentOrder = {
  id: string;
  number: string;
  date: string;
  supplier: string;
  purchaseDocument: string;
  purchaseNumber: string;
  amount: number;
  historical: boolean;
};

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]!);
}

export function PaymentOrderModal({ order, onClose }: { order: PaymentOrder; onClose: () => void }) {
  const { data: settings } = useSettings();
  const businessName = settings?.business.name ?? "Milan";
  const note = order.historical
    ? "Resumen de una orden histórica asociada. El importe indicado corresponde a esta imputación."
    : "Documento generado por el total del comprobante. No registra un pago efectivo.";
  const fields = useMemo(() => {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(order.date)
      ? order.date.split("-").reverse().join("/")
      : new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date(order.date));
    return [
      ["N.º de orden", order.number], ["Fecha", date],
      ["Proveedor", order.supplier], ["Comprobante asociado", `${order.purchaseDocument} ${order.purchaseNumber}`],
      [order.historical ? "Importe imputado a este comprobante" : "Importe", formatCurrency(order.amount)],
    ];
  }, [order]);
  const html = useMemo(() => `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>
      body{font-family:Arial,sans-serif;color:#1e293b;margin:30px}
      h1{font-size:24px} dl{border:1px solid #cbd5e1;padding:20px}
      dt{font-weight:bold;margin-top:14px} dd{margin:5px 0}
      p{font-size:13px;color:#475569}
    </style></head><body><h1>Orden de pago</h1><p>${escapeHtml(businessName)}</p>
    <dl>${fields.map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`).join("")}</dl>
    <p>${escapeHtml(note)}</p>
    </body></html>`, [businessName, fields, note]);

  function downloadDocument() {
    try {
      const pdf = new jsPDF({ unit: "mm", format: "a4" });
      const margin = 18;
      const width = 174;
      pdf.setFont("helvetica", "bold").setFontSize(20).text("Orden de pago", margin, 25);
      pdf.setFont("helvetica", "normal").setFontSize(11).text(businessName, margin, 34, { maxWidth: width });
      let y = 49;
      for (const [label, value] of fields) {
        pdf.setFont("helvetica", "bold").text(label, margin, y);
        pdf.setFont("helvetica", "normal");
        const lines: string[] = pdf.splitTextToSize(value, width);
        pdf.text(lines, margin, y + 6);
        y += 12 + lines.length * 5;
      }
      pdf.setFontSize(9).text(note, margin, y, { maxWidth: width });
      const fileNumber = order.number.replace(/[^a-zA-Z0-9_-]+/g, "-");
      pdf.save(`orden-de-pago-${fileNumber || "milan"}.pdf`);
    } catch {
      toast.error("No se pudo descargar la orden de pago.");
    }
  }

  return (
    <Modal label="Orden de pago" onClose={onClose}>
      <ModalPanel className="max-w-3xl space-y-4 p-6">
        

        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">Orden de pago {order.number}</h2>
          <Button variant="outline" onClick={onClose}>Cerrar</Button>
        </div>
        <iframe title="Documento de orden de pago" srcDoc={html} className="h-[60vh] w-full rounded-xl border border-[var(--border)] bg-white" />
        <Button type="button" variant="outline" onClick={downloadDocument}>
          <Download aria-hidden="true" className="h-4 w-4" /> Descargar PDF
        </Button>
      </ModalPanel>
    </Modal>
  );
}
