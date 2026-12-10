import assert from "node:assert/strict";
import test from "node:test";
import { getProductsPage } from "../lib/api/products";
import { cacheProductsLocally, getCachedProducts } from "../lib/offline/sales-queue";
import type { Product } from "../lib/api/types";

test("consulta una página sin reemplazar el catálogo completo y conserva la búsqueda sin conexión", async (t) => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const previousUrl = process.env.NEXT_PUBLIC_API_URL;
  const storage = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, value); },
    removeItem: (key: string) => { storage.delete(key); },
  };
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage } });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: true } });
  process.env.NEXT_PUBLIC_API_URL = "http://localhost:4001";
  t.after(() => {
    if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
    else Reflect.deleteProperty(globalThis, "window");
    if (previousNavigator) Object.defineProperty(globalThis, "navigator", previousNavigator);
    else Reflect.deleteProperty(globalThis, "navigator");
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_API_URL;
    else process.env.NEXT_PUBLIC_API_URL = previousUrl;
  });

  const products: Product[] = [
    { id: "1", name: "Café", barcode: "123", price: 10, cost: 5, profitPercentage: 100, stock: 1, minimumStock: 0, supplier: "Saphirus", category: "Alimentos", soldCount: 0 },
    { id: "2", name: "Crema", price: 10, cost: 5, profitPercentage: 100, stock: 1, minimumStock: 0, category: "Hogar", soldCount: 0 },
  ];
  cacheProductsLocally(products);
  const fetchMock = t.mock.method(globalThis, "fetch", async (input) => {
    const url = new URL(String(input));
    assert.equal(url.searchParams.get("page"), "2");
    assert.equal(url.searchParams.get("limit"), "1");
    return new Response(JSON.stringify({ items: [{ _id: "2", name: "Crema" }], total: 2, page: 2, limit: 1, totalPages: 2 }), {
      status: 200, headers: { "Content-Type": "application/json" },
    });
  });
  const page = await getProductsPage({ page: 2, limit: 1 });
  assert.equal(fetchMock.mock.callCount(), 1);
  assert.equal(page.items[0].id, "2");
  assert.equal(page.offline, false);
  assert.equal(getCachedProducts().length, 2);

  fetchMock.mock.mockImplementation(async () => { throw new TypeError("sin conexión"); });
  const fallback = await getProductsPage({ page: 1, limit: 1, search: "cafe saphirus" });
  assert.equal(fallback.offline, true);
  assert.equal(fallback.total, 1);
  assert.equal(fallback.items[0].id, "1");
  const lastPage = await getProductsPage({ page: 99, limit: 1 });
  assert.equal(lastPage.page, 2);
  assert.equal(lastPage.items[0].id, "2");

  fetchMock.mock.mockImplementation(async () => new Response('{"message":"Error"}', {
    status: 500, headers: { "Content-Type": "application/json" },
  }));
  await assert.rejects(getProductsPage({ page: 1, limit: 1 }), /Error/);
  fetchMock.mock.mockImplementation(async () => new Response('{"items":null,"totalPages":1}', {
    status: 200, headers: { "Content-Type": "application/json" },
  }));
  await assert.rejects(getProductsPage({ page: 1, limit: 1 }), TypeError);
});
