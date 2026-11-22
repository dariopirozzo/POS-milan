import assert from "node:assert/strict";
import test from "node:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { PurchaseDetailModal, type PurchaseRow } from "../components/purchases/purchase-detail-modal";

const row: PurchaseRow = {
  id: "123", source: "local", date: "2026-01-10T12:00:00Z",
  supplier: "Proveedor", total: 25,
};

function renderDetail(detail: unknown, selected = row) {
  const client = new QueryClient();
  client.setQueryData(["purchase", selected.source, selected.id], detail);
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <PurchaseDetailModal selected={selected} onClose={() => {}} />
    </QueryClientProvider>,
  );
}

test("el detalle anterior a órdenes de pago se muestra con una advertencia", () => {
  const html = renderDetail({
    purchase: { _id: "123", supplier: "Proveedor", total: 25, createdAt: row.date },
    items: [{ _id: "1", productId: { name: "Producto" }, quantity: 1, cost: 25 }],
  });
  assert.match(html, /Producto/);
  assert.match(html, /No se pudieron consultar las órdenes de pago/);
  assert.doesNotMatch(html, /Sin órdenes de pago asociadas/);
});

test("el detalle histórico muestra las órdenes asociadas", () => {
  const html = renderDetail({
    Fecha: "2026-01-10", ImpTotal: 25, detalle: [],
    paymentOrders: [{
      id: "1", number: "0001", date: "2026-01-10", supplier: "Proveedor",
      purchaseDocument: "Factura", purchaseNumber: "123", amount: 25, historical: true,
    }],
  }, { ...row, source: "dsi" });
  assert.match(html, /Orden 0001/);
  assert.match(html, /Ver orden/);
  assert.doesNotMatch(html, /No se pudieron consultar las órdenes/);
});
