import type { HistoricalSaleDetail } from "@/lib/api/sales-history";
import type { SaleDetail } from "@/lib/api/types";

export function toPrintableSale(
  sale: Pick<HistoricalSaleDetail, "id" | "status" | "createdAt" | "total" | "itemCount" | "historical" | "fiscalReference" | "items" | "customer">
    & Partial<Pick<HistoricalSaleDetail, "creditNote" | "creditNotePending" | "creditNoteReason" | "soldBy">>,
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
          ...sale.fiscalReference,
        }
      : null,
    creditNote: sale.creditNote,
    creditNotePending: sale.creditNotePending,
    creditNoteReason: sale.creditNoteReason,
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
