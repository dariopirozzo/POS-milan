"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Modal, ModalPanel } from "@/components/ui/modal";
import { apiRequest } from "@/lib/api/client";
import { getSaleDetail } from "@/lib/api/sales";
import type { Customer, SinglePaymentMethod } from "@/lib/api/types";
import { formatCurrency } from "@/lib/utils";

const methods = {
  cash: "Efectivo",
  transfer: "Transferencia",
  debit_card: "Débito",
  credit_card: "Crédito",
};

type AccountSale = {
  id: string;
  total: number;
  paid: number;
  balance: number;
  initialPayment: number;
  ticketNumber: number | null;
  createdAt: string;
  receipts: { reference: string; amount: number; method: SinglePaymentMethod; createdAt: string }[];
};

async function downloadDeliveryNote(id: string) {
  const [sale, { jsPDF }] = await Promise.all([getSaleDetail(id), import("jspdf")]);
  const pdf = new jsPDF();
  let y = 20;
  const write = (text: string) => {
    for (const line of pdf.splitTextToSize(text, 176) as string[]) {
      if (y > 275) { pdf.addPage(); y = 20; }
      pdf.text(line, 17, y);
      y += 7;
    }
  };
  const number = sale.ticketNumber ?? sale.id;
  write("Milan · Constancia interna de entrega");
  write(`Venta #${number} · ${new Date(sale.createdAt).toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" })}`);
  write(`Destinatario: ${sale.customer?.name ?? ""}`);
  if (sale.customer?.address) write(sale.customer.address);
  y += 5;
  for (const item of sale.items) write(`${item.quantity} × ${item.name}${item.barcode ? " · " + item.barcode : ""}`);
  y += 10;
  write("Recibido por: _______________________");
  write("Documento interno. Sin validez fiscal.");
  pdf.save(`entrega-venta-${number}.pdf`);
}

export function CustomerAccount({ customer, onClose }: { customer: Customer; onClose: () => void }) {
  const client = useQueryClient();
  const [selected, setSelected] = useState<string>();
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<SinglePaymentMethod>("cash");
  const [reference, setReference] = useState("");
  const key = ["customers", "account", customer.id];
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => apiRequest<AccountSale[]>(`/customers/${customer.id}/account`, { signal }),
  });
  const receipt = useMutation({
    mutationFn: (saleId: string) => apiRequest(`/sales/${saleId}/account-receipts`, {
      method: "POST", body: { reference, amount: Number(amount), method },
    }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: key }),
        client.invalidateQueries({ queryKey: ["cash-register"] }),
      ]);
      setSelected(undefined);
      toast.success("Cobro registrado");
    },
    onError: error => toast.error(error.message),
  });
  const balance = query.data?.reduce((sum, sale) => sum + sale.balance, 0);
  return (
    <Modal label="Cuenta del cliente" onClose={onClose}>
      <ModalPanel className="max-w-3xl space-y-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-xl font-semibold">{customer.name}</h2>
            {balance !== undefined && <p>Saldo de ventas Milan: {formatCurrency(balance)}</p>}
          </div>
          <Button variant="outline" onClick={onClose}>Cerrar</Button>
        </div>
        {query.isPending && <p>Cargando ventas…</p>}
        {query.isError && <p>No se pudo consultar la cuenta. <button onClick={() => query.refetch()}>Reintentar</button></p>}
        {query.data?.length === 0 && <p>El cliente aún no tiene ventas completadas en Milan.</p>}
        {query.data?.map(sale => (
          <details key={sale.id} className="space-y-3 rounded-lg border p-3">
            <summary className="cursor-pointer">
              Venta #{sale.ticketNumber ?? sale.id.slice(-6)} · {formatCurrency(sale.total)} · Saldo {formatCurrency(sale.balance)}
            </summary>
            <p>Cobrado {formatCurrency(sale.paid)} · Pago inicial {formatCurrency(sale.initialPayment)}</p>
            <ul>{sale.receipts.map(payment => (
              <li key={payment.reference}>{new Date(payment.createdAt).toLocaleDateString("es-AR")} · {methods[payment.method]} · {formatCurrency(payment.amount)}</li>
            ))}</ul>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => void downloadDeliveryNote(sale.id).catch(() => toast.error("No se pudo generar la constancia"))}>Descargar constancia de entrega</Button>
              {sale.balance > 0 && <Button onClick={() => {
                setSelected(sale.id); setAmount(sale.balance.toFixed(2)); setMethod("cash"); setReference(crypto.randomUUID());
              }} disabled={receipt.isPending || selected === sale.id}>Registrar cobro</Button>}
            </div>
            {selected === sale.id && (
              <form className="flex flex-wrap gap-2" onSubmit={event => { event.preventDefault(); receipt.mutate(sale.id); }}>
                <Input className="w-full sm:w-36" aria-label="Importe del cobro" type="number" value={amount} onChange={e => setAmount(e.target.value)} required min={0.01} max={sale.balance} step={0.01} disabled={receipt.isPending} />
                <Select className="w-full sm:w-40" aria-label="Medio de cobro" value={method} onChange={e => setMethod(e.target.value as SinglePaymentMethod)} disabled={receipt.isPending}>
                  {Object.entries(methods).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </Select>
                <Button type="submit" disabled={receipt.isPending}>Confirmar cobro</Button>
              </form>
            )}
          </details>
        ))}
      </ModalPanel>
    </Modal>
  );
}
