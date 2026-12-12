"use client";

import { PosContext, PosFormPanel, useDraftField } from "@/store/pos-workspace";
import { useContext, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal, ModalPanel } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { useIssueSaleFiscalTicket, useRetrySaleBilling, useSaleDetail } from "@/lib/hooks/use-sales";
import type { Customer, InvoiceLetter, SaleCustomer, SaleDetail, SaleInvoiceSelection } from "@/lib/api";
import {
  CONSUMER_IDENTIFICATION_MINIMUM,
  FISCAL_DOCUMENT_TYPES,
  INVOICE_A_CONDITIONS,
  INVOICE_B_CONDITIONS,
  fiscalDocumentHint,
  isValidFiscalDocument,
  isFiscalRecipientRejection,
} from "@/lib/invoice-checkout";

type InvoiceRecipient = Pick<Customer, "name"> & Omit<SaleCustomer, "id" | "name">;

type InvoiceCheckoutDialogProps = {
  customer?: InvoiceRecipient | null;
  total?: number;
  requiresIdentification?: boolean;
  initialLetter?: InvoiceLetter;
  initialError?: string | null;
  savedCustomer?: boolean;
  onClose: () => void;
  onConfirm: (selection: SaleInvoiceSelection) => Promise<boolean>;
};

export function InvoiceCheckoutDialog({
  customer, total, requiresIdentification, initialLetter, initialError, savedCustomer = Boolean(customer), onClose, onConfirm,
}: InvoiceCheckoutDialogProps) {
  const Frame = useContext(PosContext) ? PosFormPanel : Modal;
  const storedCondition = customer?.conditionIvaReceptorId ?? 5;
  const customerRequiresA = INVOICE_A_CONDITIONS.some(option => option.value === storedCondition);
  const canOmitDocument = (requiresIdentification === undefined ? total !== undefined && total < CONSUMER_IDENTIFICATION_MINIMUM : !requiresIdentification) && storedCondition === 5;
  const [letter, setLetter] = useDraftField<InvoiceLetter | null>("invoice.letter", initialLetter ?? null);
  const [name, setName] = useDraftField("invoice.name", customer?.name ?? "");
  const [address, setAddress] = useDraftField("invoice.address", customer?.address ?? "");
  const [documentType, setDocumentType] = useDraftField("invoice.documentType", initialLetter === "A" ? 80
    : initialLetter === "B" && canOmitDocument ? 99 : customer?.documentType ?? 96);
  const [documentNumber, setDocumentNumber] = useDraftField("invoice.documentNumber", initialLetter === "A" && customer?.documentType !== 80 ? "" : customer?.documentNumber ?? "");
  const [condition, setCondition] = useDraftField("invoice.condition", initialLetter === "A" && !customerRequiresA ? 1 : storedCondition);
  const [error, setError] = useDraftField<string | null>("invoice.error", initialError ?? null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submissionInProgress = useRef(false);

  const withoutDocument = letter === "B" && documentType === 99 && canOmitDocument && condition === 5;

  const confirm = async (selection: SaleInvoiceSelection) => {
    if (submissionInProgress.current) return;
    submissionInProgress.current = true;
    setIsSubmitting(true);
    try {
      if (await onConfirm(selection)) onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "No se pudo facturar la venta.");
    } finally {
      submissionInProgress.current = false;
      setIsSubmitting(false);
    }
  };

  const selectLetter = (selection: InvoiceLetter) => {
    if (selection === "B" && canOmitDocument) {
      setError(null);
      void confirm({ invoiceLetter: "B", fiscalRecipient: null });
      return;
    }
    const storedType = customer?.documentType;
    const type = selection === "A" ? 80
      : storedType && FISCAL_DOCUMENT_TYPES.some(option => option.value === storedType) ? storedType : 96;
    setDocumentType(type);
    setDocumentNumber(customer?.documentType === type ? customer?.documentNumber ?? "" : "");
    setCondition(selection === "A"
      ? (customerRequiresA ? storedCondition : 1)
      : (INVOICE_B_CONDITIONS.some(option => option.value === storedCondition) ? storedCondition : 5));
    setError(null);
    setLetter(selection);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!letter) return;
    if (withoutDocument) {
      setError(null);
      void confirm({ invoiceLetter: "B", fiscalRecipient: null });
      return;
    }
    if (letter === "A" && (!name.trim() || !address.trim())) {
      setError("Completá la razón social y el domicilio fiscal.");
      return;
    }
    if (!isValidFiscalDocument(documentType, documentNumber)) {
      setError(`Revisá el número ingresado. Formato esperado: ${fiscalDocumentHint(documentType)}.`);
      return;
    }
    setError(null);
    void confirm({
      invoiceLetter: letter,
      fiscalRecipient: {
        name: name.trim(),
        address: address.trim(),
        documentType,
        documentNumber: documentNumber.replace(/\D/g, ""),
        conditionIvaReceptorId: condition,
      },
    });
  };

  const close = () => {
    if (!submissionInProgress.current) onClose();
  };

  if (!letter) {
    return (
      <Frame key="invoice-letter" label="Elegir tipo de factura" onClose={close}>
        <ModalPanel className="max-w-md space-y-4 p-5 sm:p-6">
          <h2 className="text-xl font-semibold">¿Factura A o B?</h2>
          <div className="grid grid-cols-2 gap-3">
            <Button disabled={isSubmitting} variant="outline" onClick={() => selectLetter("A")}>Factura A</Button>
            <Button disabled={isSubmitting || customerRequiresA} onClick={() => selectLetter("B")}>
              {isSubmitting ? "Facturando…" : "Factura B"}
            </Button>
          </div>
          {customerRequiresA && <p className="text-sm text-[var(--muted)]">La condición frente al IVA de este cliente requiere Factura A.</p>}
          {error && <p className="text-sm text-[var(--danger)]" role="alert">{error}</p>}
          <Button variant="ghost" disabled={isSubmitting} onClick={close}>Cancelar</Button>
        </ModalPanel>
      </Frame>
    );
  }

  return (
    <Frame key="invoice-recipient" label={`Datos fiscales para Factura ${letter}`} onClose={close}>
      <ModalPanel className="flex max-w-lg flex-col overflow-hidden p-0">
        <div className="shrink-0 px-5 pt-5 sm:px-6">
          <h2 className="text-xl font-semibold">Datos fiscales para Factura {letter}</h2>
          {savedCustomer && !withoutDocument && <p className="mt-2 text-sm text-[var(--muted)]">Los datos se guardarán en la ficha del cliente.</p>}
        </div>
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
          <fieldset disabled={isSubmitting} className="grid gap-3">
            {!withoutDocument && <div className="space-y-1.5">
              <Label htmlFor="invoice-recipient-name">Razón social o nombre completo</Label>
              <Input id="invoice-recipient-name" value={name} onChange={event => setName(event.target.value)}
                required={letter === "A"} maxLength={250} />
            </div>}
            {letter === "B" && (
              <div className="space-y-1.5">
                <Label htmlFor="invoice-recipient-document-type">Tipo de documento</Label>
                <Select id="invoice-recipient-document-type" value={documentType} onChange={event => {
                  const type = Number(event.target.value);
                  setDocumentType(type);
                  setDocumentNumber(customer?.documentType === type ? customer.documentNumber ?? "" : "");
                  setError(null);
                }}>
                  {canOmitDocument && condition === 5 && <option value={99}>Sin identificar</option>}
                  {FISCAL_DOCUMENT_TYPES.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </Select>
              </div>
            )}
            {!withoutDocument && <div className="space-y-1.5">
              <Label htmlFor="invoice-recipient-document">{letter === "A" ? "CUIT" : "Número de documento"}</Label>
              <Input id="invoice-recipient-document" inputMode="numeric" autoComplete="off" value={documentNumber}
                aria-describedby="invoice-document-hint" placeholder={fiscalDocumentHint(documentType)}
                onChange={event => setDocumentNumber(event.target.value)} required maxLength={30} />
              <p id="invoice-document-hint" className="text-xs text-[var(--muted)]">{fiscalDocumentHint(documentType)}</p>
            </div>}
            <div className="space-y-1.5">
              <Label htmlFor="invoice-recipient-vat">Condición frente al IVA</Label>
              <Select id="invoice-recipient-vat" value={condition} onChange={event => {
                const next = Number(event.target.value);
                setCondition(next);
                if (next !== 5 && documentType === 99) setDocumentType(96);
              }}>
                {(letter === "A" ? INVOICE_A_CONDITIONS : INVOICE_B_CONDITIONS)
                  .map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
              </Select>
            </div>
            {!withoutDocument && <div className="space-y-1.5">
              <Label htmlFor="invoice-recipient-address">Domicilio fiscal</Label>
              <Input id="invoice-recipient-address" value={address} onChange={event => setAddress(event.target.value)}
                required={letter === "A"} maxLength={400} />
            </div>}
          </fieldset>
          {error && <p className="mt-3 text-sm text-[var(--danger)]" role="alert">{error}</p>}
          </div>
          <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t px-5 py-3 sm:px-6">
            <Button type="button" variant="outline" disabled={isSubmitting} onClick={() => setLetter(null)}>Volver</Button>
            <Button type="submit" disabled={isSubmitting}>{isSubmitting ? "Facturando…" : "Confirmar y facturar"}</Button>
          </div>
        </form>
      </ModalPanel>
    </Frame>
  );
}

export function ExistingSaleInvoiceDialog({
  saleId, onClose, onIssued,
}: { saleId: string; onClose: () => void; onIssued?: (sale: SaleDetail) => Promise<void> }) {
  const sale = useSaleDetail(saleId);
  const issue = useIssueSaleFiscalTicket();
  const retry = useRetrySaleBilling();

  if (!sale.data) {
    return (
      <Modal label="Facturar venta" onClose={onClose}>
        <ModalPanel className="max-w-md space-y-3 p-5">
          <p role="status">{sale.isError ? "No se pudieron cargar los datos de la venta." : "Cargando datos de la venta…"}</p>
          <Button variant="outline" onClick={onClose}>Cerrar</Button>
        </ModalPanel>
      </Modal>
    );
  }

  const finish = async (result: SaleDetail) => {
    if (result.billingStatus !== "billed" || result.status === "pending_billing") {
      throw new Error(result.billingError ?? "La autorización de la factura quedó pendiente.");
    }
    toast.success("Factura autorizada.");
    await onIssued?.(result).catch(() => toast.warning("Podés descargar la factura desde el historial de ventas."));
  };

  if (sale.data.billingStatus === "pending" && !isFiscalRecipientRejection(sale.data.billingError)) {
    const close = () => { if (!retry.isPending) onClose(); };
    return (
      <Modal label="Factura pendiente" onClose={close}>
        <ModalPanel className="max-w-md space-y-4 p-5">
          <h2 className="text-xl font-semibold">Factura pendiente</h2>
          <p className="text-sm">{sale.data.billingError ?? "ARCA todavía no confirmó la factura."}</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={retry.isPending} onClick={close}>Cerrar</Button>
            <Button disabled={retry.isPending} onClick={async () => {
              try {
                await finish(await retry.mutateAsync(saleId));
                onClose();
              } catch (error) {
                toast.warning(error instanceof Error ? error.message : "La autorización quedó pendiente.");
              }
            }}>{retry.isPending ? "Consultando…" : "Reintentar factura"}</Button>
          </div>
        </ModalPanel>
      </Modal>
    );
  }

  const savedRecipient = sale.data.ticketPayload?.customer as InvoiceRecipient | null | undefined;
  const savedLetter = sale.data.ticketPayload?.invoiceLetter;
  const customer = savedRecipient ?? sale.data.customer;
  const initialLetter = sale.data.billingStatus === "pending"
    ? savedLetter === "A" || INVOICE_A_CONDITIONS.some(option => option.value === customer?.conditionIvaReceptorId) ? "A" : "B"
    : undefined;

  return (
    <InvoiceCheckoutDialog
      customer={customer}
      total={sale.data.total}
      requiresIdentification={sale.data.requiresIdentification}
      initialLetter={initialLetter}
      initialError={sale.data.billingError}
      savedCustomer={false}
      onClose={onClose}
      onConfirm={async (selection) => {
        await finish(await issue.mutateAsync({ saleId, selection }));
        return true;
      }}
    />
  );
}
