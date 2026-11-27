import assert from "node:assert/strict";
import test from "node:test";
import { collectExcelPages, excelTable } from "../lib/excel";

test("Excel exporta los resultados filtrados con tipos numéricos y códigos de texto", () => {
  const records = [
    { category: "PERFUMERIA", barcode: "000111", price: 10.5 },
    { category: "LIMPIEZA", barcode: "000222", price: 20 },
    { category: "PERFUMERIA", barcode: "000333", price: 30 },
  ];
  const filtered = records.filter((row) => row.category === "PERFUMERIA");
  const sheet = excelTable("Productos", filtered, [
    ["Código de barras", (row) => row.barcode],
    ["Precio", (row) => row.price],
  ]);
  assert.deepEqual(sheet.rows, [
    ["000111", 10.5],
    ["000333", 30],
  ]);
  assert.equal(excelTable("Vacío", [], [["Código de barras", () => ""]]).rows.length, 0);
});

test("Excel recorre todas las páginas y rechaza un listado que cambia durante la descarga", async () => {
  const rows = await collectExcelPages(
    async (page) => ({
      total: 3,
      items: page === 1 ? [{ id: "1" }, { id: "2" }] : [{ id: "3" }],
    }),
    (row) => row.id,
  );
  assert.deepEqual(
    rows.map((row) => row.id),
    ["1", "2", "3"],
  );

  await assert.rejects(
    collectExcelPages(
      async (page) => ({
        total: page === 1 ? 3 : 4,
        items: [{ id: String(page) }],
      }),
      (row) => row.id,
    ),
    /listado cambió/,
  );

  await assert.rejects(
    collectExcelPages(
      async () => ({
        total: 2,
        items: [{ id: "repetido" }],
      }),
      (row) => row.id,
    ),
    /listado cambió/,
  );
});
