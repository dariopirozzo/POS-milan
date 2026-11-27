import assert from "node:assert/strict";
import test from "node:test";
import { lineAmount, parseQuantityInput, summarizeOrder, type SummaryRow } from "../lib/purchase-orders/summary";

test("redondea cada renglón a centavos y reproduce los importes de LL1312", () => {
  assert.equal(lineAmount(2799.89, 5), 13999.45);
  assert.equal(lineAmount(2911.33, 5), 14556.65);
  assert.equal(lineAmount(5243.7091, 3), 15731.13);
  assert.equal(lineAmount(1.005, 1), 1.01);
});

test("el resumen separa unidades, precios provisorios y artículos sin precio", () => {
  const rows: SummaryRow[] = [
    { id: "a", price: 10.5, priceStatus: "known", unit: "units" },
    { id: "b", price: 2911.33, priceStatus: "provisional", unit: "units" },
    { id: "c", price: null, priceStatus: "pending", unit: "unconfirmed" },
    { id: "d", price: 99, priceStatus: "known", unit: "units" },
  ];
  const summary = summarizeOrder(rows, new Map([["a", 3], ["b", 5], ["c", 2]]));
  assert.equal(summary.lines, 3);
  assert.equal(summary.units, 8);
  assert.equal(summary.unconfirmedQuantity, 2);
  assert.equal(summary.total, 31.5 + 14556.65);
  assert.equal(summary.pendingLines, 1);
  assert.equal(summary.provisionalLines, 1);
  assert.equal(summary.isPartial, true);
  const complete = summarizeOrder(rows, new Map([["a", 1]]));
  assert.equal(complete.isPartial, false);
  assert.equal(complete.total, 10.5);
});

test("solo acepta cantidades enteras no negativas", () => {
  assert.deepEqual(parseQuantityInput(" 12 "), { ok: true, value: 12 });
  assert.deepEqual(parseQuantityInput(""), { ok: true, value: null });
  for (const text of ["-1", "1.5", "1,5", "abc", "100000"]) assert.deepEqual(parseQuantityInput(text), { ok: false });
});
