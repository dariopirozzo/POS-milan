import assert from "node:assert/strict";
import test from "node:test";
import { resolveScannedProduct } from "../lib/api/products";
import type { Product } from "../lib/api/types";

test("el escáner usa el stock del servidor y distingue fallas de códigos inexistentes", async (t) => {
  const previousUrl = process.env.NEXT_PUBLIC_API_URL;
  process.env.NEXT_PUBLIC_API_URL = "http://localhost:4001";
  t.after(() => {
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_API_URL;
    else process.env.NEXT_PUBLIC_API_URL = previousUrl;
  });
  const cached: Product = { id: "1", name: "Producto", barcode: "1234", price: 100, cost: 50, profitPercentage: 100, stock: 0, minimumStock: 0, category: "", soldCount: 0 };
  const fetchMock = t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ items: [{ ...cached, stock: 5 }] }), { headers: { "Content-Type": "application/json" } }));
  const current = await resolveScannedProduct("1234", [cached]);
  assert.equal(current.product?.stock, 5);
  assert.equal(current.offline, false);

  fetchMock.mock.mockImplementation(async () => { throw new TypeError("Failed to fetch"); });
  const offline = await resolveScannedProduct("1234", [cached]);
  assert.equal(offline.product?.stock, 0);
  assert.equal(offline.offline, true);
  assert.deepEqual(await resolveScannedProduct("9999", [cached]), { product: null, offline: true });

  fetchMock.mock.mockImplementation(async () => new Response('{"message":"error"}', { status: 500, headers: { "Content-Type": "application/json" } }));
  await assert.rejects(resolveScannedProduct("1234", [cached]));
  fetchMock.mock.mockImplementation(async () => new Response('{"items":[]}', { headers: { "Content-Type": "application/json" } }));
  assert.deepEqual(await resolveScannedProduct("9999", [cached]), { product: null, offline: false });
});
