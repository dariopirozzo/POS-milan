"use client";

import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { ThermalSalePrintButton } from "@/components/thermal-sale-print-button";
import { Button } from "@/components/ui/button";
import { Modal, ModalPanel } from "@/components/ui/modal";
import { getSaleDetail, issueSaleCreditNote } from "@/lib/api/sales";
import type { FiscalInvoiceData, SaleDetail } from "@/lib/api/types";
import { downloadSaleReceiptPdf, openSaleReceiptPdfPreview } from "@/lib/printing/sale-receipt";
import { formatCurrency } from "@/lib/utils";

export function isCreditableInvoice(invoice?: FiscalInvoiceData | null) {
  return invoice?.provider === "arca" && /^\d{14}$/.test(invoice.cae) &&
    [1, 6, 11, 51].includes(invoice.voucherType);
}

function voucherNumber(invoice: FiscalInvoiceData) {
  return `${String(invoice.pointOfSale).padStart(5, "0")}-${String(invoice.voucherNumber).padStart(8, "0")}`;
}

type HistoricalCreditNoteSource = {
  load: (signal: AbortSignal) => Promise<SaleDetail>;
  issue: (reason: string) => Promise<SaleDetail>;
};

type SaleCreditNoteButtonProps = {
  saleId: string;
  issued?: boolean;
  historical?: HistoricalCreditNoteSource;
};

export function SaleCreditNoteButton({ saleId, issued, historical }: SaleCreditNoteButtonProps) {
  const [open, setOpen] = useState(false);
  return (
    <div className="inline-flex" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        {issued ? "Ver nota de crédito" : "Nota de crédito"}
      </Button>
      {open && <SaleCreditNoteDialog saleId={saleId} historical={historical} onClose={() => setOpen(false)} />}
    </div>
  );
}

function SaleCreditNoteDialog({ saleId, historical, onClose }: SaleCreditNoteButtonProps & { onClose: () => void }) {
  const queryKey = ["sales", historical ? "history-credit-note" : "detail", saleId];
  const saleQuery = useQuery({
    queryKey,
    queryFn: ({ signal }) => historical ? historical.load(signal) : getSaleDetail(saleId),
  });
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const [printError, setPrintError] = useState("");
  const issue = useMutation({
    mutationFn: (creditReason: string) => historical ? historical.issue(creditReason) : issueSaleCreditNote(saleId, creditReason),
    onSuccess: (sale) => {
      queryClient.setQueryData(queryKey, sale);
      if (historical) void queryClient.invalidateQueries({ queryKey: ["sales", "history-detail", saleId] });
      toast.success("Nota de crédito autorizada y guardada");
    },
    onError: () => { void saleQuery.refetch(); },
  });
  const sale = saleQuery.data;
  const invoice = sale?.fiscalInvoice;
  const note = sale?.creditNote;
  const pending = sale?.creditNotePending;
  const enteredReason = pending ? sale?.creditNoteReason ?? reason : reason;
  const close = () => { if (!issue.isPending) onClose(); };

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (enteredReason.trim() && !issue.isPending) issue.mutate(enteredReason.trim());
  }

  async function deliver(print: boolean) {
    if (!sale || !note) return;
    setPrintError("");
    try {
      if (print) {
        const opened = await openSaleReceiptPdfPreview(sale, { creditNote: note });
        if (!opened) setPrintError("Permití las ventanas emergentes para abrir el PDF e imprimirlo.");
      } else {
        await downloadSaleReceiptPdf(sale, note);
      }
    } catch {
      setPrintError("No se pudo preparar el PDF de la nota de crédito.");
    }
  }

  return (
    <Modal label="Nota de crédito ARCA" onClose={close}>
      <ModalPanel className="max-w-lg space-y-4 p-5 text-left sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">Nota de crédito ARCA</h2>
          <Button type="button" variant="outline" onClick={close} disabled={issue.isPending}>Cerrar</Button>
        </div>
        {saleQuery.isPending ? <p role="status">Cargando factura…</p> : null}
        {saleQuery.isError && !sale ? (
          <div className="space-y-2">
            <p role="alert">No se pudo cargar la factura.</p>
            <Button type="button" variant="outline" onClick={() => void saleQuery.refetch()}>Volver a cargar</Button>
          </div>
        ) : null}
        {sale && (!invoice || !isCreditableInvoice(invoice)) ? <p>La venta requiere una factura autorizada por ARCA.</p> : null}
        {invoice && isCreditableInvoice(invoice) ? (
          <p className="text-sm">Factura {voucherNumber(invoice)} · {formatCurrency(invoice.total)}</p>
        ) : null}
        {sale && note ? (
          <div className="space-y-3">
            <p className="font-semibold">Nota de crédito {voucherNumber(note)} autorizada</p>
            <p className="text-sm">CAE {note.cae} · {formatCurrency(note.total)}</p>
            <p className="text-sm">Motivo: {note.reason}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={() => void deliver(false)}>Guardar PDF</Button>
              <Button type="button" variant="outline" onClick={() => void deliver(true)}>Imprimir PDF</Button>
              <ThermalSalePrintButton sale={sale} creditNote={note} />
            </div>
            {printError && <p role="alert" className="text-sm text-[var(--danger)]">{printError}</p>}
          </div>
        ) : invoice && isCreditableInvoice(invoice) ? (
          <form className="space-y-3" onSubmit={submit}>
            <p className="text-sm">
              {pending ? "Hay una emisión pendiente. Consultá su estado en ARCA."
                : "Se emitirá una nota de crédito por el total de la factura."}
            </p>
            <label className="block space-y-1 text-sm">
              <span className="font-medium">Motivo de la nota de crédito</span>
              <textarea
                value={enteredReason}
                onChange={(event) => setReason(event.target.value)}
                maxLength={250}
                required
                readOnly={pending || issue.isPending}
                rows={3}
                className="block w-full rounded-xl border border-[var(--border)] bg-white p-3"
              />
            </label>
            {issue.error && <p role="alert" className="text-sm text-[var(--danger)]">{issue.error.message}</p>}
            <Button type="submit" disabled={issue.isPending || !enteredReason.trim()}>
              {issue.isPending ? "Consultando ARCA…" : pending ? "Consultar o reintentar emisión" : "Confirmar y emitir en ARCA"}
            </Button>
          </form>
        ) : null}
      </ModalPanel>
    </Modal>
  );
}
