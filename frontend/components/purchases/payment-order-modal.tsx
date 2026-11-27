"use client";
import { ExcelExport } from "@/components/ui/excel-export";
import { excelFields, excelDate } from "@/lib/excel";

import { useMemo, useRef } from "react";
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
  const iframe = useRef<HTMLIFrameElement>(null);
  const html = useMemo(() => {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(order.date)
      ? order.date.split("-").reverse().join("/")
      : new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date(order.date));
    const fields = [
      ["N.º de orden", order.number], ["Fecha", date],
      ["Proveedor", order.supplier], ["Comprobante asociado", `${order.purchaseDocument} ${order.purchaseNumber}`],
      [order.historical ? "Importe imputado a este comprobante" : "Importe", formatCurrency(order.amount)],
    ];
    return `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>
      body{font-family:Arial,sans-serif;color:#1e293b;margin:30px}
      h1{font-size:24px} dl{border:1px solid #cbd5e1;padding:20px}
      dt{font-weight:bold;margin-top:14px} dd{margin:5px 0}
      p{font-size:13px;color:#475569}
    </style></head><body><h1>Orden de pago</h1><p>${escapeHtml(settings?.business.name ?? "Milan")}</p>
    <dl>${fields.map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`).join("")}</dl>
    <p>${order.historical ? "Resumen de una orden histórica asociada. El importe indicado corresponde a esta imputación." : "Documento generado por el total del comprobante. No registra un pago efectivo."}</p>
    </body></html>`;
  }, [order, settings?.business.name]);

  return (
    <Modal label="Orden de pago" onClose={onClose}>
      <ModalPanel className="max-w-3xl space-y-4 p-6">
        <ExcelExport
          options={{
            fileName: "orden-de-pago",
            sheets: () => [
              excelFields("Orden de pago", {
                Número: order.number,
                Fecha: excelDate(order.date),
                Proveedor: order.supplier,
                Comprobante: order.purchaseDocument,
                "Número de comprobante": order.purchaseNumber,
                Importe: order.amount,
                Origen: order.historical ? "DSI" : "Milan",
              }),
            ],
          }}
        />

        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">Orden de pago {order.number}</h2>
          <Button variant="outline" onClick={onClose}>Cerrar</Button>
        </div>
        <iframe ref={iframe} title="Documento de orden de pago" srcDoc={html} className="h-[60vh] w-full rounded-xl border border-[var(--border)] bg-white" />
        <Button onClick={() => {
          const preview = iframe.current?.contentWindow;
          if (!preview) {
            toast.error("No se pudo abrir la vista de impresión.");
            return;
          }
          try {
            preview.focus();
            preview.print();
          } catch {
            toast.error("No se pudo imprimir la orden de pago.");
          }
        }}>Imprimir documento</Button>
      </ModalPanel>
    </Modal>
  );
}
