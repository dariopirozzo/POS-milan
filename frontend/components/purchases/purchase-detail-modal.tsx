"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, Eye, Pencil, Printer, X } from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Modal, ModalPanel } from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { apiRequest } from "@/lib/api/client";
import { useSettings } from "@/lib/hooks/use-settings";
import {
  buildPurchaseOrderHtml,
  downloadPurchaseOrderPdf,
  type PurchaseOrderPdfInput,
} from "@/lib/printing/purchase-order-pdf";
import { formatCurrency } from "@/lib/utils";
import { PaymentOrderModal, type PaymentOrder } from "./payment-order-modal";

export type PurchaseRow = {
  id: string;
  source: "local" | "dsi";
  date: string;
  supplier: string;
  total: number;
  document?: string;
  number?: string;
  cancelled?: boolean;
  kind?: string;
  hasPaymentOrder?: boolean | null;
};

type SupplierDetails = {
  name: string;
  address?: string;
  phone?: string;
  email?: string;
  documentNumber?: string;
} | null;

export type LocalPurchaseDetail = {
  paymentOrders?: PaymentOrder[];
  purchase: {
    _id: string;
    __v?: number;
    supplier: string;
    supplierId?: string;
    total: number;
    purchaseNumber?: number;
    invoiceNumber?: string;
    notes?: string;
    createdAt: string;
  };
  items: Array<{
    _id: string;
    productId: { _id: string; name?: string; barcode?: string };
    quantity: number;
    cost: number;
  }>;
  supplierDetails?: SupplierDetails;
};

type HistoricalDetail = {
  paymentOrders?: PaymentOrder[];
  IdMovimiento?: number;
  comprobante?: string;
  Numero?: string;
  Fecha?: string;
  ImpTotal?: number;
  FechaBaja?: string;
  Observaciones?: string;
  supplierDetails?: SupplierDetails;
  detalle?: Array<{
    Renglon: number;
    CodArticulo: string;
    Descripcion?: string;
    Cantidad: number;
    ImpUnitario: number;
    ImpNeto: number;
  }>;
};

export function PurchaseDetailModal({
  selected,
  onClose,
  onEdit,
  isOpeningEditor = false,
}: {
  selected: PurchaseRow;
  onClose: () => void;
  onEdit?: () => void;
  isOpeningEditor?: boolean;
}) {
  const { data: settings } = useSettings();
  const queryClient = useQueryClient();
  const createOrder = useMutation({
    mutationFn: () => apiRequest<PaymentOrder>(`/purchases/${selected.id}/payment-order?source=${selected.source}`, { method: "POST", body: {} }),
    onSuccess: (order) => {
      void queryClient.invalidateQueries({ queryKey: ["purchase", selected.source, selected.id] });
      void queryClient.invalidateQueries({ queryKey: ["purchases"] });
      void queryClient.invalidateQueries({ queryKey: ["supplier-purchases"] });
      setPaymentOrder(order);
    },
    onError: (error) => toast.error(error.message),
  });
  const [paymentOrder, setPaymentOrder] = useState<PaymentOrder | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewReady, setPreviewReady] = useState(false);
  const previewId = useId();
  const detailPreviewIframeRef = useRef<HTMLIFrameElement | null>(null);
  const detail = useQuery({
    queryKey: ["purchase", selected.source, selected.id],
    queryFn: ({ signal }) =>
      apiRequest<LocalPurchaseDetail | HistoricalDetail>(
        `/purchases/${selected.id}?source=${selected.source}`,
        { signal },
      ),
  });
  const detailData = detail.data;

  const detailPdfInput = useMemo<PurchaseOrderPdfInput | null>(() => {
    if (!detailData) return null;

    const business = {
      name: settings?.business.name ?? "Milan",
      address: settings?.business.address ?? "",
      cuil: settings?.business.arcaCuil ?? "",
      email: settings?.profile.email ?? "",
    };

    if ("purchase" in detailData) {
      const orderNumber = detailData.purchase.invoiceNumber || (detailData.purchase.purchaseNumber
        ? String(detailData.purchase.purchaseNumber).padStart(4, "0")
        : detailData.purchase._id.slice(-6).toUpperCase());

      return {
        orderNumber,
        date: detailData.purchase.createdAt,
        supplier: detailData.supplierDetails ?? { name: detailData.purchase.supplier },
        business,
        items: detailData.items.map((item) => ({
          description: item.productId?.name ?? "Producto no disponible",
          barcode: item.productId?.barcode,
          quantity: item.quantity,
          unitCost: item.cost,
        })),
        notes: detailData.purchase.notes,
        total: detailData.purchase.total,
      };
    }

    const items = (detailData.detalle ?? []).map((line) => ({
      description: line.Descripcion?.trim() || "Producto no disponible",
      barcode: line.CodArticulo,
      quantity: line.Cantidad,
      unitCost: line.ImpUnitario,
    }));

    return {
      orderNumber: detailData.Numero || selected.number || selected.id,
      date: detailData.Fecha || selected.date,
      supplier: detailData.supplierDetails ?? { name: selected.supplier },
      business,
      items: items.length
        ? items
        : [
            {
              description: detailData.comprobante || selected.document || "Comprobante de compra",
              quantity: 1,
              unitCost: detailData.ImpTotal ?? selected.total,
            },
          ],
      notes: detailData.Observaciones,
      total: detailData.ImpTotal ?? selected.total,
    };
  }, [detailData, selected, settings?.business, settings?.profile]);

  const detailPreviewHtml = useMemo(
    () =>
      detailPdfInput
        ? buildPurchaseOrderHtml(detailPdfInput, selected.document || "Orden de compra")
        : null,
    [detailPdfInput, selected.document],
  );

  const title = [selected.document ?? "Compra", selected.number ?? detailPdfInput?.orderNumber]
    .filter(Boolean).join(" ");
  const total = detailPdfInput?.total ?? selected.total;
  const supplier = detailPdfInput?.supplier;
  const date = detailPdfInput?.date ?? selected.date;
  const parsedDate = new Date(date);
  const formattedDate = selected.source === "dsi" && typeof date === "string"
    ? date.slice(0, 10).split("-").reverse().join("/")
    : Number.isNaN(parsedDate.getTime()) ? "—" : new Intl.DateTimeFormat("es-AR", {
        timeZone: "America/Argentina/Buenos_Aires",
      }).format(parsedDate);
  const items = detailData && !("purchase" in detailData) && !detailData.detalle?.length
    ? []
    : detailPdfInput?.items ?? [];
  const paymentOrders = detailData?.paymentOrders;
  const canCreateOrder = !selected.cancelled && (selected.source === "local" || selected.kind === "F");

  function printPurchase() {
    const frame = detailPreviewIframeRef.current?.contentWindow;
    try {
      if (frame && previewReady) {
        frame.focus();
        frame.print();
        return;
      }
    } catch {
      // If the browser blocks printing from the frame, provide the PDF.
    }
    if (detailPdfInput) downloadPurchaseOrderPdf(detailPdfInput);
  }

  return (
    <>
      {!paymentOrder && (
        <Modal label={title} onClose={onClose}>
          <ModalPanel className="max-w-5xl">
            <header className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-[var(--border)] bg-white px-4 py-3 sm:px-6">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold leading-tight sm:text-xl">{title}</h2>
                <p className="mt-1 text-sm text-[var(--muted)]">{formattedDate}</p>
              </div>
              <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label="Cerrar detalle" onClick={onClose}>
                <X className="h-5 w-5" />
              </Button>
            </header>

            <div className="space-y-5 p-4 sm:p-6">
              <section aria-label="Resumen de la compra" className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-[var(--border)] bg-[var(--background)] p-4 sm:px-5">
                <div className="min-w-0">
                  <p className="text-xs text-[var(--muted)]">Proveedor</p>
                  <p className="font-semibold">{supplier?.name ?? selected.supplier}</p>
                  {supplier?.documentNumber && <p className="text-xs text-[var(--muted)]">CUIT / Documento: {supplier.documentNumber}</p>}
                </div>
                <div className="sm:text-right">
                  <p className="text-xs text-[var(--muted)]">Total de la compra</p>
                  <p className="text-2xl font-semibold tabular-nums sm:text-3xl">{formatCurrency(total)}</p>
                  {(selected.cancelled || selected.source === "dsi") && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5 sm:justify-end">
                      {selected.cancelled && <Badge variant="warning">Anulada</Badge>}
                      {selected.source === "dsi" && <Badge variant="outline">Histórico DSI</Badge>}
                    </div>
                  )}
                </div>
              </section>

              {detail.isLoading ? (
                <div role="status" aria-label="Cargando detalle" className="grid gap-4 md:grid-cols-[minmax(0,1fr)_16rem]">
                  <Skeleton className="h-40" />
                  <Skeleton className="h-32" />
                </div>
              ) : detail.isError ? (
                <div role="alert" className="flex flex-wrap items-center gap-3">
                  <p>No se pudo cargar el detalle.</p>
                  <Button variant="outline" size="sm" onClick={() => void detail.refetch()}>Reintentar</Button>
                </div>
              ) : detailData && detailPdfInput && (
                <>
                  <section className="space-y-3" aria-label="Acciones del comprobante">
                    <div className="flex flex-wrap gap-2">
                      {onEdit && "purchase" in detailData && (
                        <Button variant="outline" disabled={isOpeningEditor || createOrder.isPending} onClick={onEdit}>
                          <Pencil className="h-4 w-4" /> Editar compra
                        </Button>
                      )}
                      <Button variant="outline" onClick={printPurchase}>
                        <Printer className="h-4 w-4" /> Imprimir
                      </Button>
                      <Button variant="outline" onClick={() => downloadPurchaseOrderPdf(detailPdfInput)}>
                        <Download className="h-4 w-4" /> Descargar PDF
                      </Button>
                      
                      <Button variant="ghost" aria-expanded={previewOpen} aria-controls={previewId} onClick={() => setPreviewOpen(!previewOpen)}>
                        <Eye className="h-4 w-4" /> {previewOpen ? "Ocultar vista previa" : "Vista previa"}
                      </Button>
                    </div>
                    <div
                      id={previewId}
                      aria-hidden={!previewOpen}
                      className={previewOpen ? "overflow-hidden rounded-xl border border-[var(--border)] bg-white" : "pointer-events-none absolute h-0 w-0 overflow-hidden"}
                    >
                      {detailPreviewHtml && (
                        <iframe
                          ref={detailPreviewIframeRef}
                          title="Vista previa del comprobante"
                          srcDoc={detailPreviewHtml}
                          onLoad={() => setPreviewReady(true)}
                          tabIndex={previewOpen ? 0 : -1}
                          className={previewOpen ? "mx-auto block h-[min(55dvh,36rem)] w-full max-w-[210mm] border-0" : "block h-[297mm] w-[210mm] border-0"}
                        />
                      )}
                    </div>
                  </section>
                  <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_16rem]">
                    <div className="min-w-0 space-y-4">
                      <section aria-labelledby={`${previewId}-items`} className="overflow-hidden rounded-2xl border border-[var(--border)]">
                        <div className="flex items-baseline justify-between gap-2 px-4 py-3">
                          <h3 id={`${previewId}-items`} className="font-semibold">Productos</h3>
                          <span className="text-xs text-[var(--muted)]">{items.length} {items.length === 1 ? "renglón" : "renglones"}</span>
                        </div>
                        {items.length ? (
                          <Table>
                            <TableHeader className="bg-[var(--background)]">
                              <TableRow>
                                <TableHead className="pl-4">Producto</TableHead>
                                <TableHead className="hidden text-right sm:table-cell">Cant.</TableHead>
                                <TableHead className="hidden text-right sm:table-cell">Costo unitario</TableHead>
                                <TableHead className="pr-4 text-right">Subtotal</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {items.map((item, index) => (
                                <TableRow key={index}>
                                  <TableCell className="whitespace-normal pl-4">
                                    <p className="font-medium">{item.description}</p>
                                    {item.barcode && <p className="text-xs text-[var(--muted)]">Código {item.barcode}</p>}
                                    <p className="text-xs tabular-nums text-[var(--muted)] sm:hidden">{item.quantity} × {formatCurrency(item.unitCost)}</p>
                                  </TableCell>
                                  <TableCell className="hidden text-right tabular-nums sm:table-cell">{item.quantity}</TableCell>
                                  <TableCell className="hidden whitespace-nowrap text-right tabular-nums sm:table-cell">{formatCurrency(item.unitCost)}</TableCell>
                                  <TableCell className="whitespace-nowrap pr-4 text-right font-semibold tabular-nums">{formatCurrency(item.quantity * item.unitCost)}</TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        ) : (
                          <p className="border-t border-[var(--border)] px-4 py-4 text-sm text-[var(--muted)]">Sin renglones registrados.</p>
                        )}
                      </section>
                      {detailPdfInput.notes && (
                        <section className="rounded-2xl border border-[var(--border)] p-4">
                          <h3 className="font-semibold">Observaciones</h3>
                          <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--muted)]">{detailPdfInput.notes}</p>
                        </section>
                      )}
                    </div>

                    <section className="rounded-2xl border border-[var(--border)] p-4">
                      <h3 className="font-semibold">Órdenes de pago</h3>
                      {!Array.isArray(paymentOrders) ? (
                        <p role="alert" className="mt-2 text-sm text-[var(--muted)]">No se pudieron consultar las órdenes de pago.</p>
                      ) : paymentOrders.length ? (
                        <>
                          {"purchase" in detailData && paymentOrders.length === 1 && paymentOrders[0].amount !== total && (
                            <p className="mt-2 text-sm text-[var(--muted)]">El importe de la orden emitida difiere del total actual de la compra.</p>
                          )}
                          <ul className="mt-2 divide-y divide-[var(--border)]">
                            {paymentOrders.map((order) => (
                              <li key={order.id} className="space-y-2 py-2 text-sm">
                                <p className="font-medium">Orden {order.number}</p>
                                <p className="tabular-nums text-[var(--muted)]">{formatCurrency(order.amount)}{order.historical ? " · Histórica" : ""}</p>
                                <Button size="sm" variant="outline" onClick={() => setPaymentOrder(order)}>Ver orden</Button>
                              </li>
                            ))}
                          </ul>
                        </>
                      ) : (
                        <div className="mt-2 space-y-3">
                          <p className="text-sm text-[var(--muted)]">Sin orden asociada</p>
                          {canCreateOrder && (
                            <Button size="sm" disabled={createOrder.isPending || isOpeningEditor} onClick={() => createOrder.mutate()}>
                              {createOrder.isPending ? "Creando…" : "Crear orden de pago"}
                            </Button>
                          )}
                        </div>
                      )}
                    </section>
                  </div>
                </>
              )}
            </div>
          </ModalPanel>
        </Modal>
      )}
      {paymentOrder && <PaymentOrderModal order={paymentOrder} onClose={() => setPaymentOrder(null)} />}
    </>
  );
}
