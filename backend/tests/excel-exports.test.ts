import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import mongoose, { Types } from 'mongoose';
import JSZip from 'jszip';
import { app } from '../src/app';
import { buildExcel } from '../src/services/exports/xlsx';
import { openWorkbook } from '../src/services/purchase-orders/xlsx';
import { generateToken } from '../src/utils/jwt';

test('Excel conserva códigos, números y texto literal con encabezados y filtros', async () => {
  const buffer = await buildExcel([
    {
      name: 'Datos / "Milan"',
      headers: ['EAN', 'Importe', 'Texto', 'Estado'],
      rows: [
        ['0001234567890', 1234.56, '=1+1 & <dato>', true],
        [null, -15.25, 'TINTURA\u0001', false],
      ],
    },
    { name: 'Datos / "Milan"', headers: ['Vacío'], rows: [] },
  ]);
  const workbook = await openWorkbook(buffer);
  assert.equal(workbook.sheets.length, 2);
  assert.equal(workbook.sheets[0].text(2, 'A'), '0001234567890');
  assert.equal(workbook.sheets[0].number(2, 'B'), 1234.56);
  assert.equal(workbook.sheets[0].text(2, 'C'), '=1+1 & <dato>');
  assert.equal(workbook.sheets[0].cell(2, 'C')?.hasFormula, false);
  assert.equal(workbook.sheets[0].number(3, 'B'), -15.25);
  assert.equal(workbook.sheets[0].text(3, 'C'), 'TINTURA');
  assert.notEqual(workbook.sheets[0].name, workbook.sheets[1].name);
  const zip = await JSZip.loadAsync(buffer);
  const sheet = await zip.file('xl/worksheets/sheet1.xml')!.async('string');
  assert.match(sheet, /state="frozen"/);
  assert.match(sheet, /autoFilter ref="A1:D3"/);
});

test('Exportaciones autenticadas incluyen todas las ventas y cajas DSI del período del negocio', async (t) => {
  process.env.JWT_SECRET = 'excel-exports-test-secret';
  await mongoose.connect('mongodb://127.0.0.1:27028/?replicaSet=milanLocal', {
    dbName: `milan-excel-test-${randomUUID()}`,
    serverSelectionTimeoutMS: 3000,
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await mongoose.connection.dropDatabase();
    mongoose.connection.removeAllListeners('disconnected');
    await mongoose.disconnect();
  });
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  if (!address || typeof address === 'string')
    throw Error('Servidor no disponible');
  const businessId = new Types.ObjectId();
  const otherBusiness = new Types.ObjectId();
  const sale = {
    Fecha: '2026-11-01',
    FechaAlta: '2026-11-01T12:00:00',
    IdEntidad: 0,
    Numero: '000001',
    Tipo: 'F',
    ImpTotal: 10.5,
    Signo: 1,
    detalle: [
      { Cantidad: 2, CodArticulo: '000111', ImpUnitario: 5.25, ImpNeto: 10.5 },
    ],
  };
  await mongoose.connection
        .collection('sales')
    .insertMany([
      ...Array.from({ length: 30 }, (_, i) => ({
        ...sale,
        businessId,
          source: 'dsi',
        IdMovimiento: i + 1,
      })),
      { ...sale, businessId: otherBusiness, source: 'dsi', IdMovimiento: 999 },
      { ...sale, businessId, source: 'dsi', IdMovimiento: 998, Fecha: '2026-10-01' },
    ]);
  await mongoose.connection.collection('dsi_cajas').insertMany(
    Array.from({ length: 20 }, (_, i) => ({
      businessId,
      Id: i + 1,
      Apertura: '2026-11-01T09:00:00',
      Cierre: '2026-11-01T18:00:00',
      AperturaCaja: 100,
      CierreCaja: 200,
      Usuario: 'Operador',
    })),
  );
  const token = generateToken({
    businessId: String(businessId),
    userId: String(new Types.ObjectId()),
    role: 'admin',
    email: 'test@example.test',
  });
  const base = `http://127.0.0.1:${address.port}/exports`;
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
  assert.equal(
    (await fetch(base + '/sales?from=2026-11-01&to=2026-11-02')).status,
    401,
  );
  const sales = await fetch(base + '/sales?from=2026-11-01&to=2026-11-02', {
    headers,
  });
  assert.equal(sales.status, 200);
  assert.match(sales.headers.get('content-type') ?? '', /spreadsheetml/);
  const workbook = await openWorkbook(Buffer.from(await sales.arrayBuffer()));
  assert.equal(workbook.sheets[0].maxRow, 31);
  assert.equal(workbook.sheets[0].number(2, 'K'), 10.5);
  const cash = await fetch(
    base + '/cash-register?from=2026-11-01&to=2026-11-02',
    { headers },
  );
  assert.equal(cash.status, 200);
  const cashWorkbook = await openWorkbook(
    Buffer.from(await cash.arrayBuffer()),
  );
  assert.equal(cashWorkbook.sheets[0].maxRow, 21);
  assert.ok(
    cashWorkbook.sheets.some((sheet) => sheet.name === 'Resumen del período'),
  );
  assert.equal(
    (await fetch(base + '/sales?from=2026-02-30&to=2026-11-02', { headers }))
      .status,
    400,
  );
  const posted = await fetch(base + '/xlsx', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      sheets: [
        {
          name: 'Catálogo grande',
          headers: ['Texto'],
          rows: Array.from({ length: 200 }, () => ['x'.repeat(1000)]),
        },
      ],
    }),
  });
  assert.equal(posted.status, 200);
  assert.equal(
    (
      await fetch(base + '/xlsx', {
        method: 'POST',
        headers,
        body: JSON.stringify({ sheets: [] }),
      })
    ).status,
    400,
  );
});
