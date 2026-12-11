import assert from "node:assert/strict";
import test from "node:test";
import { createPosWorkspace } from "../store/pos-workspace";

test("el POS de origen conserva sus escaneos, campos y cobro durante cambios de pestaña y recargas", () => {
  const entries = new Map<string, string>();
  const storage = {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
  } as Storage;
  const ws = createPosWorkspace(storage, "negocio/cajero");
  ws.update(1, draft => ({ ...draft, scans: ["1234", "1234"], fields: { discountPercent: "10" } }));
  ws.add();
  ws.update(2, draft => ({ ...draft, fields: { search: "café" } }));
  ws.update(1, draft => ({ ...draft, scans: draft.scans.slice(1), pending: {
    clientReference: "venta-1", paymentMethod: "cash", items: [{ productId: "p", quantity: 1 }],
  } }));
  ws.close(1);
  const restored = createPosWorkspace(storage, "negocio/cajero");
  assert.equal(restored.store.getState().active, 2);
  assert.equal(restored.read(2)?.fields.search, "café");
  assert.equal(restored.read(1)?.pending?.clientReference, "venta-1");
  assert.deepEqual(restored.read(1)?.scans, ["1234"]);
  assert.equal(restored.read(1)?.fields.discountPercent, "10");
  assert.equal(createPosWorkspace(storage, "negocio/otro").read(1)?.pending, undefined);
  restored.close(2);
  assert.equal(restored.store.getState().active, 1);
});

test("el último POS anterior vuelve a mostrarse como POS 1 y los adicionales reutilizan su número", () => {
  let raw = JSON.stringify({ active: 19, next: 20, tabs: [
    { id: 19, cart: [], fields: { search: "café" }, scans: [] },
  ] });
  const storage = { getItem: () => raw, setItem: (_: string, value: string) => { raw = value; } } as Storage;
  const ws = createPosWorkspace(storage, "prueba");
  ws.close(19);
  assert.equal(ws.read(19)?.number, 1);
  assert.equal(ws.read(19)?.fields.search, "café");
  ws.add();
  ws.close(20);
  ws.add();
  assert.equal(ws.read(20), undefined);
  assert.equal(ws.read(21)?.number, 2);
  assert.equal(createPosWorkspace(storage, "prueba").read(19)?.number, 1);
});
