import type { Product, Customer } from "@/lib/api/types";
import type { Supplier } from "@/lib/api/suppliers";
import { excelTable, excelDate, excelFields } from "@/lib/excel";

export function productSheet(products: readonly Product[]) {
  return excelTable("Productos", products, [
    ["ID", (p) => p.id],
    ["Nombre", (p) => p.name],
    ["Código de barras principal", (p) => p.barcode],
    ["Códigos de barras alternativos", (p) => p.alternateBarcodes?.join(", ")],
    ["Categoría", (p) => p.category],
    ["Proveedor", (p) => p.supplier],
    ["Costo", (p) => p.cost],
    ["Precio", (p) => p.price],
    ["Stock", (p) => p.stock],
    ["Stock mínimo", (p) => p.minimumStock],
    ["IVA", (p) => p.vatTreatment ?? "Tasa general del negocio"],
  ]);
}

export function customerSheet(customers: readonly Customer[]) {
  return excelTable("Clientes", customers, [
    ["ID", (c) => c.id],
    ["Nombre", (c) => c.name],
    ["Documento", (c) => c.documentNumber],
    ["Condición IVA (código)", (c) => c.conditionIvaReceptorId],
    ["Email", (c) => c.email],
    ["Teléfono", (c) => c.phone],
    ["Dirección", (c) => c.address],
    ["Localidad", (c) => c.profile?.city],
    ["Provincia", (c) => c.profile?.province],
    ["Código postal", (c) => c.profile?.postalCode],
    ["Notas", (c) => c.notes],
    ["Estado", (c) => (c.inactive ? "Inactivo" : "Activo")],
    ["Compras", (c) => c.purchasesCount],
    ["Facturas A", (c) => c.invoiceACount],
    ["Total comprado", (c) => c.totalSpent],
    ["Saldo Milan", (c) => c.outstandingBalance],
    ["Última compra", (c) => excelDate(c.lastPurchaseAt)],
  ]);
}

export function supplierSheet(suppliers: readonly Supplier[]) {
  return excelTable("Proveedores", suppliers, [
    ["ID", (s) => s.id],
    ["ID DSI", (s) => s.dsiId],
    ["Nombre", (s) => s.name],
    ["Documento", (s) => s.documentNumber],
    ["Email", (s) => s.email],
    ["Teléfono", (s) => s.phone],
    ["Dirección", (s) => s.address],
    ["Notas", (s) => s.notes],
    ["Estado", (s) => (s.inactive ? "Inactivo" : "Activo")],
  ]);
}

export function saleDetailSheets(sale: import("@/lib/api/types").SaleDetail) {
  return [
    excelFields("Venta", {
      ID: sale.id,
      Fecha: excelDate(sale.createdAt),
      Cliente: sale.customer?.name,
      Ticket: String(sale.ticketNumber ?? ""),
      Subtotal: sale.subtotal,
      "Descuento (%)": sale.discountPercentage,
      Descuento: sale.discountAmount,
      Total: sale.total,
      CAE: sale.fiscalInvoice?.cae,
    }),
    excelTable("Productos vendidos", sale.items, [
      ["Producto", (item) => item.name],
      ["Código de barras", (item) => item.barcode],
      ["Cantidad", (item) => item.quantity],
      ["Precio unitario", (item) => item.price],
      ["Total", (item) => item.total],
    ]),
    excelTable("Pagos", sale.paymentBreakdown, [
      ["Medio de pago", (payment) => payment.method],
      ["Importe", (payment) => payment.amount],
    ]),
  ];
}
