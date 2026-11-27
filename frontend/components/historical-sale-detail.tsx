"use client";
import { ExcelExport } from "@/components/ui/excel-export";
import { excelFields, excelTable, excelDate } from "@/lib/excel";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Modal, ModalPanel } from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { SaleDetail } from "@/lib/api";
import { getHistoricalSale, type HistoricalSaleDetail as HistoricalSaleData } from "@/lib/api/sales-history";
import { useSettings } from "@/lib/hooks/use-settings";
import {
  buildSaleReceiptHtml,
  downloadSaleReceiptPdf,
  tryPrintSaleReceipt,
} from "@/lib/printing/sale-receipt";
import { formatCurrency } from "@/lib/utils";

function toPrintableSale(
  sale: HistoricalSaleData,
  business?: { name?: string; address?: string; arcaCuil?: string },
): SaleDetail {
  const numericTicket = Number(String(sale.historical.number).replace(/\D/g, "").slice(-8));
  const items = sale.items.map((item) => {
    const lineTotal = Number((item.net * (1 + (item.vat || 0) / 100) + (item.internalTax || 0)).toFixed(2));
    const unitPrice = item.quantity > 0 ? Number((lineTotal / item.quantity).toFixed(2)) : item.unitNet;
    return {
      id: String(item.id),
      productId: String(item.id),
      name: item.name,
      barcode: item.barcode,
      quantity: item.quantity,
      price: unitPrice,
      total: lineTotal,
    };
  });
  const subtotal = items.reduce((sum, item) => sum + item.total, 0) || sale.total;
  const discountAmount = Math.max(0, Number((subtotal - sale.total).toFixed(2)));

  return {
    id: sale.id,
    status: sale.status,
    ticketNumber: Number.isFinite(numericTicket) && numericTicket > 0 ? numericTicket : null,
    subtotal,
    discountPercentage: subtotal > 0 && discountAmount > 0 ? Number(((discountAmount / subtotal) * 100).toFixed(2)) : 0,
    discountAmount,
    total: sale.total,
    createdAt: sale.createdAt,
    invoiceType: sale.historical.cae ? "fiscal_ticket" : "consumer_final",
    paymentMethod: "cash",
    paymentBreakdown: [],
    itemCount: sale.itemCount,
    ticketStatus: "ready",
    billingStatus: sale.historical.cae ? "billed" : "not_applicable",
    billingError: null,
    fiscalInvoice: sale.historical.cae
      ? {
          provider: "arca",
          pointOfSale: 1,
          voucherType: sale.historical.document.toUpperCase().includes("A") ? 1 : 6,
          voucherNumber: Number.isFinite(numericTicket) ? numericTicket : 0,
          cae: sale.historical.cae,
          caeDueDate: sale.historical.caeDueDate ?? "",
          documentType: 99,
          documentNumber: 0,
          total: sale.total,
          currency: "PES",
        }
      : null,
    soldBy: sale.soldBy ? { id: "", name: sale.soldBy.name, email: "" } : null,
    customer: sale.customer ? { id: "", name: sale.customer.name } : null,
    cashRegisterSession: null,
    ticketPayload: {
      businessName: business?.name || "Milan",
      businessAddress: business?.address || "",
      businessCuil: business?.arcaCuil || null,
      items: items.map((item) => ({
        description: item.name,
        quantity: item.quantity,
        unitPrice: item.price,
        lineTotal: item.total,
        barcode: item.barcode,
      })),
    },
    items,
  };
}

export function HistoricalSaleDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: settings } = useSettings();
  const query = useQuery({
    queryKey: ["sales", "history-detail", id],
    queryFn: ({ signal }) => getHistoricalSale(id, signal),
  });
  const sale = query.data;
  const printableSale = useMemo(
    () => (sale ? toPrintableSale(sale, settings?.business) : null),
    [sale, settings?.business],
  );

  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (!printableSale) return;
    let cancelled = false;

    buildSaleReceiptHtml(printableSale)
      .then((html) => {
        if (!cancelled) setPreviewHtml(html);
      })
      .catch(() => {
        if (!cancelled) setPreviewHtml(null);
      });

    return () => {
      cancelled = true;
    };
  }, [printableSale]);

  return (
    <Modal label="Detalle de venta" onClose={onClose}>
      <ModalPanel className="max-w-5xl space-y-4 p-4 sm:p-6">
        {sale ? <ExcelExport
          options={{
            fileName: "venta-dsi",
            sheets: () => [
              excelFields("Venta DSI", {
                Número: sale.historical.number,
                Comprobante: sale.historical.document,
                Cliente: sale.customer?.name,
                Fecha: excelDate(sale.createdAt),
                Total: sale.total,
                CAE: sale.historical.cae,
              }),
              excelTable("Detalle DSI", sale.items, [
                ["Producto", (i) => i.name],
                ["Código", (i) => i.barcode],
                ["Cantidad", (i) => i.quantity],
                ["Unitario neto", (i) => i.unitNet],
                ["Neto", (i) => i.net],
                ["IVA (%)", (i) => i.vat],
                ["Impuesto interno", (i) => i.internalTax],
              ]),
              excelTable("Imputaciones", sale.allocations, [
                ["Número", (a) => a.number],
                ["Tipo", (a) => a.type],
                ["Importe", (a) => a.amount],
                ["Medios", (a) => a.methods.join(", ")],
                ["Anulado", (a) => a.cancelled],
              ]),
            ],
          }}
        /> : null}

        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--muted)]">
              Detalle de venta
            </p>
            <h2 className="mt-1 text-xl font-semibold sm:text-2xl">
              {sale ? `${sale.historical.document} ${sale.historical.number}` : "Detalle de venta"}
            </h2>
          </div>
          <Button variant="outline" onClick={onClose}>Cerrar</Button>
        </div>

        {query.isPending && (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
            <Skeleton className="h-72" />
            <Skeleton className="h-72" />
          </div>
        )}

        {query.isError && (
          <div role="alert" className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <p>No se pudo cargar el comprobante.</p>
            <Button size="sm" variant="outline" onClick={() => void query.refetch()}>Reintentar</Button>
          </div>
        )}

        {sale && printableSale && (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_330px]">
            <div className="min-w-0 space-y-4">
              <dl className="grid gap-3 rounded-2xl border border-[var(--border)] bg-white p-4 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-[var(--muted)]">Fecha</dt>
                  <dd className="font-medium">
                    {new Date(sale.createdAt).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" })}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--muted)]">Cliente</dt>
                  <dd className="font-medium">{sale.customer?.name ?? "Consumidor final"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--muted)]">Operador</dt>
                  <dd className="font-medium">{sale.soldBy?.name ?? "Sin asignar"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--muted)]">Total</dt>
                  <dd className="font-semibold tabular-nums">
                    {formatCurrency(sale.total)}
                    {sale.status === "cancelled" && <Badge variant="outline" className="ml-2">Anulado</Badge>}
                  </dd>
                </div>
                {sale.historical.cae && (
                  <div>
                    <dt className="text-xs text-[var(--muted)]">CAE</dt>
                    <dd className="font-medium">{sale.historical.cae}</dd>
                  </div>
                )}
                {sale.historical.caeDueDate && (
                  <div>
                    <dt className="text-xs text-[var(--muted)]">Vencimiento CAE</dt>
                    <dd className="font-medium">{sale.historical.caeDueDate}</dd>
                  </div>
                )}
              </dl>

              <Card className="bg-white/95">
                <CardHeader className="pb-3">
                  <CardTitle>Productos ({sale.items.length})</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-[var(--border)]">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-[#fbf8f6] hover:bg-[#fbf8f6]">
                          <TableHead>Producto</TableHead>
                          <TableHead>Cantidad</TableHead>
                          <TableHead>Unitario neto</TableHead>
                          <TableHead>IVA</TableHead>
                          <TableHead>Total</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {sale.items.map((item) => {
                          const lineTotal = item.net * (1 + (item.vat || 0) / 100) + (item.internalTax || 0);
                          return (
                            <TableRow key={item.id}>
                              <TableCell>
                                <p className="font-medium text-[var(--foreground)]">{item.name}</p>
                                <p className="text-xs text-[var(--muted)]">{item.barcode || "Sin código"}</p>
                              </TableCell>
                              <TableCell>{item.quantity}</TableCell>
                              <TableCell className="tabular-nums">{formatCurrency(item.unitNet)}</TableCell>
                              <TableCell>{item.vat}%</TableCell>
                              <TableCell className="font-semibold tabular-nums">{formatCurrency(lineTotal)}</TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>

              <Card className="bg-white/95">
                <CardHeader className="pb-3">
                  <CardTitle>Cobros y créditos aplicados</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {sale.allocations.length === 0 && (
                    <p className="text-sm text-[var(--muted)]">{sale.historical.paymentLabel}</p>
                  )}
                  {sale.allocations.map((link) => (
                    <div
                      key={link.type + link.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] p-3 text-sm"
                    >
                      <span>
                        {link.type === "P" ? "Recibo" : "Nota de crédito"} {link.number}
                        {link.methods.length ? " · " + link.methods.join(" / ") : ""}
                        {link.cancelled && " · Anulado"}
                      </span>
                      <strong className="tabular-nums">{formatCurrency(link.amount)}</strong>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>

            <div className="space-y-4">
              <Card className="bg-white/95">
                <CardHeader className="pb-3">
                  <CardTitle>Vista previa PDF</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="h-80 overflow-hidden rounded-[20px] border border-[var(--border)] bg-white">
                    {previewHtml ? (
                      <iframe
                        ref={iframeRef}
                        title="Vista previa comprobante"
                        srcDoc={previewHtml}
                        className="h-full w-full border-0"
                      />
                    ) : (
                      <div className="p-3 text-xs text-[var(--secondary)]">
                        Generando vista previa del comprobante...
                      </div>
                    )}
                  </div>
                  <div className="grid gap-2">
                    <Button
                      className="w-full"
                      onClick={async () => {
                        if (previewHtml) {
                          try {
                            iframeRef.current?.contentWindow?.focus();
                            iframeRef.current?.contentWindow?.print();
                            return;
                          } catch {
                            // fallback below
                          }
                        }
                        const printed = await tryPrintSaleReceipt(printableSale);
                        if (!printed) await downloadSaleReceiptPdf(printableSale);
                      }}
                    >
                      Imprimir ticket
                    </Button>
                    <Button
                      variant="outline"
                      className="w-full"
                      onClick={() => {
                        void downloadSaleReceiptPdf(printableSale);
                      }}
                    >
                      Descargar PDF
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        )}
      </ModalPanel>
    </Modal>
  );
}
