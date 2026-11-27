"use client";
import { ExcelExport } from "@/components/ui/excel-export";
import { excelFields, excelTable, excelDate } from "@/lib/excel";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download } from "lucide-react";
import { useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Modal, ModalPanel } from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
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

type LocalDetail = {
  paymentOrders?: PaymentOrder[];
  purchase: {
    _id: string;
    supplier: string;
    total: number;
    purchaseNumber?: number;
    invoiceNumber?: string;
    notes?: string;
    createdAt: string;
  };
  items: Array<{
    _id: string;
    productId: { name: string; barcode?: string } | null;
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
}: {
  selected: PurchaseRow;
  onClose: () => void;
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
  const detailPreviewIframeRef = useRef<HTMLIFrameElement | null>(null);
  const detail = useQuery({
    queryKey: ["purchase", selected.source, selected.id],
    queryFn: ({ signal }) =>
      apiRequest<LocalDetail | HistoricalDetail>(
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

  return (
    <>
    {!paymentOrder && <Modal label="Detalle de compra" onClose={onClose}>
      <ModalPanel className="max-w-5xl space-y-4 p-4 sm:p-6">
        {detailPdfInput ? <ExcelExport
          options={{
            fileName: "detalle-compra",
            disabled: detail.isPending || detail.isError,
            sheets: () => [
              excelFields("Compra", {
                Número: detailPdfInput.orderNumber,
                Fecha: excelDate(detailPdfInput.date),
                Proveedor: selected.supplier,
                Origen: selected.source === "dsi" ? "DSI" : "Milan",
                Total: detailPdfInput.total,
                Notas: detailPdfInput.notes,
              }),
              excelTable("Detalle", detailPdfInput.items, [
                ["Producto", (i) => i.description],
                ["Código", (i) => i.barcode],
                ["Cantidad", (i) => i.quantity],
                ["Costo unitario", (i) => i.unitCost],
                ["Subtotal", (i) => i.quantity * i.unitCost],
              ]),
            ],
          }}
        /> : null}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--muted)]">
              Detalle de comprobante
            </p>
            <h2 className="mt-1 text-xl font-semibold">
              {selected.document ?? "Compra"} {selected.number ?? ""}
            </h2>
          </div>
          <Button variant="outline" onClick={onClose}>
            Cerrar
          </Button>
        </div>
        <p className="text-sm font-medium">
          {selected.supplier} · {formatCurrency(selected.total)}
        </p>
        {selected.source === "dsi" && (
          <p className="text-sm text-[var(--muted)]">
            Comprobante importado de solo lectura. {selected.cancelled ? "Comprobante anulado." : ""}
          </p>
        )}
        {detail.isLoading ? (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
            <Skeleton className="h-72" />
            <Skeleton className="h-72" />
          </div>
        ) : detail.isError ? (
          <p role="alert">No se pudo cargar el detalle.</p>
        ) : (
          detailData && (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
              <div className="min-w-0 space-y-4">
                <div className="rounded-xl border border-[var(--border)] p-3 text-sm">
                  <h3 className="mb-2 font-semibold">Órdenes de pago asociadas</h3>
                  {!Array.isArray(detailData.paymentOrders) ? (
                    <p role="alert" className="text-[var(--muted)]">
                      No se pudieron consultar las órdenes de pago. Actualizá o reiniciá el servidor.
                    </p>
                  ) : detailData.paymentOrders.length ? detailData.paymentOrders.map((order) => (
                    <div key={order.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span>Orden {order.number} · {formatCurrency(order.amount)}{order.historical ? " (histórica)" : ""}</span>
                      <Button size="sm" variant="outline" onClick={() => setPaymentOrder(order)}>Ver orden</Button>
                    </div>
                  )) : <div className="space-y-2"><p className="text-[var(--muted)]">Falta orden de pago.</p>{!selected.cancelled && (selected.source === "local" || selected.kind === "F") && <Button size="sm" disabled={createOrder.isPending} onClick={() => createOrder.mutate()}>Crear orden de pago</Button>}</div>}
                </div>
                {"purchase" in detailData ? (
                  <div className="space-y-3">
                    <div className="space-y-2 rounded-xl border border-[var(--border)] p-3">
                      {detailData.items.map((item) => (
                        <div key={item._id} className="flex items-center justify-between gap-2 text-sm">
                          <span>{item.productId?.name ?? "Producto no disponible"}</span>
                          <span className="font-medium tabular-nums">
                            {item.quantity} × {formatCurrency(item.cost)} ={" "}
                            {formatCurrency(item.quantity * item.cost)}
                          </span>
                        </div>
                      ))}
                    </div>
                    {detailData.purchase.notes && (
                      <div className="rounded-xl border border-[var(--border)] bg-[var(--background)] p-3 text-sm">
                        <p className="font-semibold">Comentarios:</p>
                        <p className="mt-1 text-[var(--muted)]">{detailData.purchase.notes}</p>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-4 text-sm">
                    {detailData.Observaciones && <p>{detailData.Observaciones}</p>}
                    <div className="rounded-xl border border-[var(--border)] p-3">
                      <h3 className="mb-2 font-semibold">Renglones</h3>
                      {detailData.detalle?.length ? (
                        <div className="space-y-1.5">
                          {detailData.detalle.map((line) => (
                            <div key={line.Renglon} className="flex items-center justify-between gap-2">
                              <span className="min-w-0 truncate">{line.CodArticulo} · {line.Descripcion || "Producto no disponible"}</span>
                              <span className="shrink-0 font-medium tabular-nums">
                                {line.Cantidad} × {formatCurrency(line.ImpUnitario)}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[var(--muted)]">Sin renglones registrados.</p>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <Card className="min-w-0 bg-white/95">
                <CardHeader className="pb-3">
                  <CardTitle>Vista previa PDF</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div
                    className="h-80 overflow-x-auto overflow-y-hidden rounded-[20px] border border-[var(--border)] bg-white"
                    role="region"
                    aria-label="Vista previa desplazable del comprobante"
                    tabIndex={0}
                  >
                    {detailPreviewHtml ? (
                      <iframe
                        ref={detailPreviewIframeRef}
                        title="Vista previa comprobante de compra"
                        srcDoc={detailPreviewHtml}
                        className="block h-full w-[210mm] max-w-none border-0"
                      />
                    ) : (
                      <div className="p-3 text-xs text-[var(--secondary)]">Generando vista previa...</div>
                    )}
                  </div>
                  <p className="text-xs text-[var(--muted)]">
                    Deslizá la vista previa para ver el comprobante completo.
                  </p>
                  <div className="grid gap-2">
                    <Button
                      className="w-full"
                      disabled={!detailPreviewHtml}
                      onClick={() => {
                        try {
                          detailPreviewIframeRef.current?.contentWindow?.focus();
                          detailPreviewIframeRef.current?.contentWindow?.print();
                        } catch {
                          if (detailPdfInput) downloadPurchaseOrderPdf(detailPdfInput);
                        }
                      }}
                    >
                      Imprimir comprobante
                    </Button>
                    <Button
                      variant="outline"
                      className="w-full"
                      disabled={!detailPdfInput}
                      onClick={() => {
                        if (detailPdfInput) downloadPurchaseOrderPdf(detailPdfInput);
                      }}
                    >
                      <Download className="h-4 w-4" /> Descargar PDF
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </div>
          )
        )}
      </ModalPanel>
    </Modal>}
    {paymentOrder && <PaymentOrderModal order={paymentOrder} onClose={() => setPaymentOrder(null)} />}
    </>
  );
}
