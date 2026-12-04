import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import JSZip from 'jszip';
import mongoose, { Types } from 'mongoose';
import { app } from '../src/app';
import { Product } from '../src/models/Product';
import { Purchase } from '../src/models/Purchase';
import { StockMovement } from '../src/models/StockMovement';
import { openWorkbook } from '../src/services/purchase-orders/xlsx';
import { generateToken } from '../src/utils/jwt';
import { biobellusFixture, buildXlsx, cannonNpFixture, docFixture, ehmFixture, llFixture } from './helpers/xlsx-fixture';

type Row = { id: string; sheetName: string; cell: string; code: string; name: string; price: number | null; priceStatus: string; quantity: number | null; unexpected?: string; block: string; unit: string; offerPrice?: number; notice?: string; unitsPerPack?: number };

async function setup(t: test.TestContext) {
  const database = `milan-purchase-orders-test-${randomUUID()}`;
  await mongoose.connect('mongodb://127.0.0.1:27028/?replicaSet=milanLocal', { dbName: database, serverSelectionTimeoutMS: 3000 });
  const server = app.listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await mongoose.connection.dropDatabase();
    mongoose.connection.removeAllListeners('disconnected');
    await mongoose.disconnect();
  });
  await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('Servidor de prueba no disponible');
  process.env.JWT_SECRET = 'purchase-orders-test-secret';
  const tokenFor = (businessId: Types.ObjectId) => generateToken({ businessId: String(businessId), userId: String(new Types.ObjectId()), role: 'admin', email: 'test@example.test' });
  const call = (token: string) => async (path: string, init: { method?: string; body?: unknown; raw?: Buffer; fileName?: string } = {}) => {
    const response = await fetch(`http://127.0.0.1:${address.port}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.raw ? { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(init.fileName ?? 'lista.xlsx') } : { 'Content-Type': 'application/json' }),
      },
      body: init.raw ? new Uint8Array(init.raw) : init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    const type = response.headers.get('content-type') ?? '';
    return { status: response.status, headers: response.headers, body: type.includes('json') ? await response.json() : Buffer.from(await response.arrayBuffer()) };
  };
  return { tokenFor, call };
}

const cellValue = async (buffer: Buffer, sheet: number, ref: string) => {
  const workbook = await openWorkbook(buffer);
  const match = /^([A-Z]+)(\d+)$/.exec(ref)!;
  return workbook.sheets[sheet].cell(Number(match[2]), match[1]);
};

test('pedidos: plantillas, edición y descarga fiel sin tocar catálogo ni stock', async (t) => {
  const { tokenFor, call } = await setup(t);
  const businessId = new Types.ObjectId();
  const api = call(tokenFor(businessId));
  const other = call(tokenFor(new Types.ObjectId()));
  const product = await Product.create({ businessId, name: 'Detergente', barcode: '02202', cost: 5, price: 10, profitPercentage: 100, stock: 7 });

  // DOC: artículos después de la fila 3719, títulos sin precio y cantidades previas.
  const docBuffer = await docFixture();
  const doc = await api('/purchase-orders', { method: 'POST', raw: docBuffer, fileName: 'Lista septiembre (vigencia 08-09) ñandú.xlsx' });
  assert.equal(doc.status, 201);
  assert.equal(doc.body.template.id, 'doc-lista-simple');
  // DOC has no list metadata. Both screens still need a JSON object after persistence.
  assert.deepEqual(doc.body.list, {});
  assert.deepEqual((await api('/purchase-orders')).body.items[0].list, {});
  assert.deepEqual((await api(`/purchase-orders/${doc.body.id}`)).body.list, {});
  const docRows: Row[] = doc.body.rows;
  assert.deepEqual(docRows.map(row => row.cell), ['D4', 'D5', 'D3721', 'D3722']);
  assert.equal(docRows[2].code, '000820');
  assert.equal(docRows[3].priceStatus, 'pending');
  assert.equal(docRows[1].quantity, 3);
  assert.equal(doc.body.baseline, 'undecided');
  assert.equal((await api(`/purchase-orders/${doc.body.id}/quantities`, { method: 'PATCH', body: { items: [{ rowId: '0!D4', quantity: 1 }] } })).status, 409);
  assert.equal((await api(`/purchase-orders/${doc.body.id}/baseline`, { method: 'POST', body: { mode: 'keep' } })).status, 200);
  for (const quantity of [-1, 1.5, 100000]) {
    assert.equal((await api(`/purchase-orders/${doc.body.id}/quantities`, { method: 'PATCH', body: { items: [{ rowId: '0!D4', quantity }] } })).status, 400);
  }
  assert.equal((await api(`/purchase-orders/${doc.body.id}/quantities`, { method: 'PATCH', body: { items: [{ rowId: '0!D999', quantity: 1 }] } })).status, 400);
  assert.equal((await api(`/purchase-orders/${doc.body.id}/quantities`, { method: 'PATCH', body: { items: [{ rowId: '0!D3721', quantity: 4 }, { rowId: '0!D5', quantity: 0 }] } })).status, 200);
  const docDownload = await api(`/purchase-orders/${doc.body.id}/download`);
  assert.equal(docDownload.status, 200);
  assert.match(String(docDownload.headers.get('content-disposition')), /filename\*=UTF-8''Lista%20septiembre%20%28vigencia%2008-09%29%20%C3%B1and%C3%BA\.xlsx/);
  const docFile = docDownload.body as Buffer;
  assert.deepEqual((await cellValue(docFile, 0, 'D3721'))?.value, { kind: 'number', value: 4 });
  assert.equal(await cellValue(docFile, 0, 'D5'), undefined);
  assert.equal((await cellValue(docFile, 0, 'H1'))?.hasFormula, true);
  // El resto del paquete es idéntico al original, salvo la hoja editada y el recálculo al abrir.
  const before = await JSZip.loadAsync(docBuffer);
  const after = await JSZip.loadAsync(docFile);
  assert.deepEqual(Object.keys(after.files), Object.keys(before.files));
  for (const name of Object.keys(before.files).filter(entry => !before.files[entry].dir)) {
    const same = (await before.file(name)!.async('nodebuffer')).equals(await after.file(name)!.async('nodebuffer'));
    assert.equal(same, !['xl/worksheets/sheet1.xml', 'xl/workbook.xml'].includes(name), name);
  }
  assert.match(await after.file('xl/workbook.xml')!.async('string'), /fullCalcOnLoad="1"/);
  const again = (await api(`/purchase-orders/${doc.body.id}/download`)).body as Buffer;
  assert.ok(again.equals(docFile));

  // Mismo nombre, otro borrador; cada comercio ve solo los suyos.
  const twin = await api('/purchase-orders', { method: 'POST', raw: docBuffer, fileName: 'Lista septiembre (vigencia 08-09) ñandú.xlsx' });
  assert.notEqual(twin.body.id, doc.body.id);
  assert.equal(twin.body.rows.find((row: Row) => row.cell === 'D3721').quantity, null);
  assert.equal((await api('/purchase-orders')).body.items.length, 2);
  assert.equal((await other('/purchase-orders')).body.items.length, 0);
  for (const [method, path, body] of [
    ['GET', ''], ['GET', '/download'], ['DELETE', ''],
    ['POST', '/baseline', { mode: 'keep' }], ['PATCH', '/quantities', { items: [{ rowId: '0!D4', quantity: 1 }] }],
  ] as [string, string, unknown?][]) {
    assert.equal((await other(`/purchase-orders/${doc.body.id}${path}`, { method, body })).status, 404, `${method} ${path}`);
  }

  // Empezar vacío limpia las cantidades previas en la descarga.
  assert.equal((await api(`/purchase-orders/${twin.body.id}/baseline`, { method: 'POST', body: { mode: 'empty' } })).status, 200);
  const emptied = (await api(`/purchase-orders/${twin.body.id}/download`)).body as Buffer;
  assert.equal(await cellValue(emptied, 0, 'D5'), undefined);
  assert.equal((await api(`/purchase-orders/${twin.body.id}/baseline`, { method: 'POST', body: { mode: 'keep' } })).status, 409);

  // EHM: dos tablas en la misma fila, tonos con ceros, precio sugerido fuera del costo y totales de hoja intactos.
  const ehm = await api('/purchase-orders', { method: 'POST', raw: await ehmFixture(), fileName: 'ehm.xlsx' });
  assert.equal(ehm.status, 201);
  const ehmRows: Row[] = ehm.body.rows;
  assert.deepEqual(ehmRows.map(row => `${row.sheetName}!${row.cell}`), [
    'PRODUCTOS!B14', 'PRODUCTOS!B17', 'COLORACION!B11', 'IDI MAKE UP - CUVAGE!B3', 'IDI MAKE UP - CUVAGE!J3', 'IDI MAKE UP - CUVAGE!B4', 'IDI MAKE UP - CUVAGE!J4',
  ]);
  assert.equal(ehmRows[0].price, 23700);
  assert.equal(ehmRows[0].notice, '¡NUEVO!');
  assert.equal(ehmRows[1].code, '00.11');
  assert.equal(ehmRows[1].notice, undefined);
  assert.equal(ehmRows[3].notice, 'SIN STOCK');
  assert.equal(ehmRows[4].price, null);
  assert.equal(ehmRows[4].priceStatus, 'pending');
  assert.equal(ehm.body.preloadedCount, 1);
  await api(`/purchase-orders/${ehm.body.id}/baseline`, { method: 'POST', body: { mode: 'keep' } });
  const [left, right] = [ehmRows[3].id, ehmRows[4].id];
  await api(`/purchase-orders/${ehm.body.id}/quantities`, { method: 'PATCH', body: { items: [{ rowId: left, quantity: 4 }, { rowId: right, quantity: 9 }] } });
  const ehmFile = (await api(`/purchase-orders/${ehm.body.id}/download`)).body as Buffer;
  assert.deepEqual((await cellValue(ehmFile, 2, 'B3'))?.value, { kind: 'number', value: 4 });
  assert.deepEqual((await cellValue(ehmFile, 2, 'J3'))?.value, { kind: 'number', value: 9 });
  assert.equal((await cellValue(ehmFile, 2, 'E3'))?.hasFormula, true);
  assert.equal((await cellValue(ehmFile, 0, 'B16'))?.hasFormula, true);
  assert.deepEqual((await cellValue(ehmFile, 1, 'B11'))?.value, { kind: 'number', value: 6 });

  // Biobellus: ceros iniciales, tarifa y unidad pendientes, encabezado comercial editable.
  const bio = await api('/purchase-orders', { method: 'POST', raw: await biobellusFixture(), fileName: 'bio.xlsx' });
  assert.equal(bio.status, 201);
  const bioRows: Row[] = bio.body.rows;
  assert.equal(bioRows[0].code, '00101722');
  assert.equal(bioRows[0].price, null);
  assert.equal(bioRows[0].unit, 'unconfirmed');
  assert.equal(bioRows[0].unitsPerPack, 80);
  assert.equal(bioRows[0].references.length, 4);
  assert.equal(bio.body.headerFields.length, 3);
  await api(`/purchase-orders/${bio.body.id}/baseline`, { method: 'POST', body: { mode: 'keep' } });
  assert.equal((await api(`/purchase-orders/${bio.body.id}/header`, { method: 'PATCH', body: { fields: [{ id: '4', value: 'Milan & Co <perfumería>' }] } })).status, 200);
  assert.equal((await api(`/purchase-orders/${bio.body.id}/header`, { method: 'PATCH', body: { fields: [{ id: '77', value: 'x' }] } })).status, 400);
  await api(`/purchase-orders/${bio.body.id}/quantities`, { method: 'PATCH', body: { items: [{ rowId: bioRows[0].id, quantity: 12 }] } });
  const bioFile = (await api(`/purchase-orders/${bio.body.id}/download`)).body as Buffer;
  assert.deepEqual((await cellValue(bioFile, 0, 'D4'))?.value, { kind: 'text', value: 'Milan & Co <perfumería>' });
  assert.deepEqual((await cellValue(bioFile, 0, 'B11'))?.value, { kind: 'text', value: '00101722' });
  assert.deepEqual((await cellValue(bioFile, 0, 'A11'))?.value, { kind: 'number', value: 12 });
  assert.deepEqual((await cellValue(bioFile, 0, 'A12'))?.value, { kind: 'number', value: 2 });
  assert.equal(JSON.stringify((await api(`/purchase-orders/${bio.body.id}`)).body.headerFields[0].value), '"Milan & Co <perfumería>"');

  // LL1312: edita B sin tocar G/H; la oferta no se aplica sola; valores raros quedan a la vista.
  const ll = await api('/purchase-orders', { method: 'POST', raw: await llFixture(), fileName: 'LL1312 (VIGENCIA DEL 09-11 AL 14-11).xlsx' });
  assert.equal(ll.status, 201);
  const llRows: Row[] = ll.body.rows;
  assert.deepEqual(llRows.map(row => row.cell), ['B63', 'B64', 'B67']);
  assert.equal(ll.body.list.validity, 'VIGENCIA DEL 09/11/26 AL 14/11/26');
  assert.equal(llRows[0].quantity, null);
  assert.equal(llRows[0].offerPrice, null);
  assert.equal(llRows[1].offerPrice, 2799.89);
  assert.equal(llRows[1].price, 2911.33);
  assert.equal(llRows[1].priceStatus, 'provisional');
  assert.equal(llRows[2].unexpected, 'dos');
  assert.equal(llRows[1].block, 'UNILEVER DE ARG.S.A.');
  assert.equal(llRows[2].block, 'S.C. JOHNSON');
  await api(`/purchase-orders/${ll.body.id}/baseline`, { method: 'POST', body: { mode: 'keep' } });
  await api(`/purchase-orders/${ll.body.id}/quantities`, { method: 'PATCH', body: { items: [{ rowId: '0!B64', quantity: 5 }] } });
  const llFile = (await api(`/purchase-orders/${ll.body.id}/download`)).body as Buffer;
  assert.deepEqual((await cellValue(llFile, 0, 'B64'))?.value, { kind: 'number', value: 5 });
  assert.equal(await cellValue(llFile, 0, 'B63').then(cell => cell?.value.kind), 'text');
  assert.equal((await cellValue(llFile, 0, 'G64'))?.hasFormula, true);
  assert.equal((await cellValue(llFile, 0, 'H64'))?.hasFormula, true);
  assert.equal((await cellValue(llFile, 0, 'G65'))?.hasFormula, true);
  const llXml = await (await JSZip.loadAsync(llFile)).file('xl/worksheets/sheet1.xml')!.async('string');
  assert.match(llXml, /<c r="G64" s="1" t="e"><f>B64\*D64<\/f><v>#VALUE!<\/v><\/c>/);

  const cannonBuffer = await cannonNpFixture();
  const cannon = await api('/purchase-orders', { method: 'POST', raw: cannonBuffer, fileName: 'Pedido.XLSX' });
  assert.equal(cannon.status, 201);
  assert.equal(cannon.body.template.id, 'cannon-np');
  assert.deepEqual(cannon.body.sheets, [{ index: 1, name: 'NP', rows: 5 }]);
  const cannonRows: Row[] = cannon.body.rows;
  assert.deepEqual(cannonRows.map(row => row.id), ['1!B6', '1!D6', '1!F6', '1!H6', '1!B10']);
  assert.equal(cannonRows[0].code, '0001/2');
  assert.equal(cannonRows[2].name, 'Familia Tres · EDC x 250 x 6');
  assert.equal(cannonRows[4].block, 'Premium · Familia Premium');
  assert.equal(cannonRows[4].price, null);
  assert.equal(cannon.body.headerFields.length, 13);
  assert.equal(cannon.body.headerFields.find((field: { id: string }) => field.id === 'branch').value, '02');
  const cannonPath = `/purchase-orders/${cannon.body.id}`;
  assert.equal((await api(`${cannonPath}/baseline`, { method: 'POST', body: { mode: 'empty' } })).status, 200);
  assert.equal((await api(`${cannonPath}/quantities`, { method: 'PATCH', body: {
    items: cannonRows.slice(0, 4).map((row, index) => ({ rowId: row.id, quantity: index + 1 })),
  } })).status, 200);
  assert.equal((await api(`${cannonPath}/header`, { method: 'PATCH', body: { fields: [
    { id: 'company', value: 'Milan & Co.' }, { id: 'branch', value: '' },
    { id: 'area', value: 'Capital' }, { id: 'payment', value: 'Transferencia' },
    { id: 'observations', value: 'Entregar a la tarde' },
  ] } })).status, 200);
  const cannonDownload = await api(`${cannonPath}/download`);
  assert.equal(cannonDownload.status, 200);
  const cannonFile = cannonDownload.body as Buffer;
  const downloaded = await openWorkbook(cannonFile);
  assert.equal(downloaded.sheets[0].hidden, true);
  assert.deepEqual(['B', 'D', 'F', 'H'].map(col => downloaded.sheets[1].number(6, col)), [1, 2, 3, 4]);
  assert.equal(downloaded.sheets[1].number(10, 'B'), null);
  assert.equal(downloaded.sheets[1].text(1, 'D'), 'Milan & Co.');
  assert.equal(downloaded.sheets[1].text(1, 'H'), 'SUC');
  assert.equal(downloaded.sheets[1].text(1, 'E'), 'ZONA: Capital');
  assert.equal(downloaded.sheets[1].text(13, 'E'), 'Transferencia');
  assert.equal(downloaded.sheets[1].text(14, 'A'), 'OBSERVACIONES: Entregar a la tarde');
  assert.equal(downloaded.sheets[1].cell(7, 'H')?.hasFormula, true);
  assert.equal(downloaded.sheets[1].isMergedFollower(15, 'F'), true);
  assert.equal(await (await JSZip.loadAsync(cannonFile)).file('xl/worksheets/sheet1.xml')!.async('string'),
    await (await JSZip.loadAsync(cannonBuffer)).file('xl/worksheets/sheet1.xml')!.async('string'));
  const cannonReimported = await api('/purchase-orders', { method: 'POST', raw: cannonFile });
  assert.equal(cannonReimported.status, 201);
  assert.equal(cannonReimported.body.headerFields.find((field: { id: string }) => field.id === 'observations').value, 'Entregar a la tarde');

  // Formato desconocido o incompleto: nunca se arma un pedido que parezca completo.
  const unknown = await api('/purchase-orders', { method: 'POST', raw: await buildXlsx([{ name: 'X', rows: { 1: { A: 'hola', B: 'mundo' } } }]), fileName: 'x.xlsx' });
  assert.equal(unknown.status, 422);
  assert.match(unknown.body.message, /pendiente de revisión/);
  const partial = await api('/purchase-orders', { method: 'POST', raw: await buildXlsx([{ name: 'PRODUCTOS', rows: { 12: { A: 'Codigo', B: 'Pedido', C: 'Descripcion', D: 'P. Final', E: 'Total', F: 'P. Sugerido' }, 13: { A: 'K1', C: 'Uno', D: 10 } } }]), fileName: 'p.xlsx' });
  assert.equal(partial.status, 422);
  assert.match(partial.body.message, /pendiente de revisión/);
  assert.equal((await api('/purchase-orders', { method: 'POST', raw: Buffer.from('no es un zip'), fileName: 'roto.xlsx' })).status, 422);
  assert.equal((await api('/purchase-orders', { method: 'POST', raw: docBuffer, fileName: 'lista.pdf' })).status, 400);

  // Crear, editar y descargar pedidos no registra compras, costos ni stock.
  const current = await Product.findById(product._id);
  assert.equal(current?.stock, 7);
  assert.equal(current?.cost, 5);
  assert.equal(await Product.countDocuments(), 1);
  assert.equal(await Purchase.countDocuments(), 0);
  assert.equal(await StockMovement.countDocuments(), 0);
});
