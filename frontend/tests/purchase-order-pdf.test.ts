import assert from "node:assert/strict";
import test from "node:test";
import { buildPurchaseOrderHtml, buildPurchaseOrderPdf, type PurchaseOrderPdfInput } from "../lib/printing/purchase-order-pdf";

const order: PurchaseOrderPdfInput = {
  orderNumber: "123",
  date: "2026-01-10",
  supplier: { name: "Proveedor" },
  business: { name: "Milan" },
  items: [
    { barcode: "02202", description: "Detergente suelto", quantity: 2, unitCost: 10 },
    { description: "Producto sin codigo", quantity: 1, unitCost: 5 },
  ],
  total: 25,
};

test("la vista previa separa código y producto", () => {
  const html = buildPurchaseOrderHtml(order);
  assert.match(html, /<th[^>]*>CÓDIGO<\/th>\s*<th>PRODUCTO<\/th>/);
  assert.match(html, /<td>02202<\/td>\s*<td>Detergente suelto<\/td>/);
  assert.match(html, /<td>—<\/td>\s*<td>Producto sin codigo<\/td>/);
});

test("el PDF conserva código y nombre completo, incluso con varias líneas y páginas", () => {
  const longName = Array.from({ length: 500 }, (_, i) => `palabra${i}`).join(" ");
  const pdf = buildPurchaseOrderPdf({
    ...order,
    items: [...order.items, { barcode: "123456789012345678901234567890", description: longName, quantity: 1, unitCost: 1 }],
  });
  const content = pdf.output();
  assert.ok(pdf.getNumberOfPages() > 1);
  for (const text of ["02202", "Detergente suelto", "Producto sin codigo", "palabra0", "palabra499"]) {
    assert.ok(content.includes(text), `Falta ${text} en el PDF`);
  }
});
