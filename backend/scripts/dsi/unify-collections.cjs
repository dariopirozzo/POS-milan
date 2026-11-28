const { execFileSync } = require('node:child_process');
const { mkdir } = require('node:fs/promises');
const path = require('node:path');
const { mongo: { MongoClient } } = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });

const uri = process.env.MONGODB_URI;
if (!uri) throw Error('Configurá MONGODB_URI en backend/.env o en el entorno.');
const url = new URL(uri);
const databaseName = url.pathname.slice(1) || 'pos-milan';
const noBackup = process.argv.includes('--sin-respaldo');

function dateValue(value) {
  if (!value) return undefined;
  const raw = String(value);
  const date = new Date(raw.includes('T') ? `${raw}-03:00` : `${raw}T00:00:00-03:00`);
  if (!Number.isFinite(+date)) throw Error('Fecha DSI inválida: ' + raw);
  return date;
}

function zeroTotals() {
  return { cash: 0, transfer: 0, credit_card: 0, debit_card: 0 };
}

async function copyChunks(rows, makeOperation, target) {
  let operations = [];
  let count = 0;
  for await (const row of rows) {
    operations.push(makeOperation(row));
    count++;
    if (operations.length === 500) {
      await target.bulkWrite(operations, { ordered: false });
      operations = [];
    }
  }
  if (operations.length) await target.bulkWrite(operations, { ordered: false });
  return count;
}

async function main() {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
  try {
    await client.connect();
    const db = client.db(databaseName);
    const business = await db.collection('businesses').findOne({}, { projection: { _id: 1 } });
    if (!business) throw Error('No se encontró el comercio de Milan en la base destino.');
    const dsiNames = (await db.listCollections({}, { nameOnly: true }).toArray())
      .map(collection => collection.name).filter(name => name.startsWith('dsi_'));
    if (!dsiNames.length) {
      console.log('No quedan colecciones dsi_* en', databaseName);
      return;
    }

    if (!noBackup) {
      const backupDirectory = path.resolve(__dirname, '../../../.local/dsi/backups');
      await mkdir(backupDirectory, { recursive: true, mode: 0o700 });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const backupFile = path.join(backupDirectory, `${databaseName}-unify-${stamp}.archive.gz`);
      execFileSync('mongodump', [`--uri=${uri}`, `--archive=${backupFile}`, '--gzip'], { stdio: 'inherit' });
      console.log('Respaldo previo:', path.relative(process.cwd(), backupFile));
    }

    const supplierRows = await db.collection('dsi_proveedores').find({ businessId: business._id }).toArray();
    const suppliersByDsiId = new Map(supplierRows.map(row => [Number(row.Id), row]));
    let customersCopied = 0, suppliersCopied = 0, purchasesCopied = 0, shiftsCopied = 0, receiptsCopied = 0;

    customersCopied = await copyChunks(
      db.collection('dsi_clientes').find({ businessId: business._id }),
      row => ({ updateOne: {
        filter: { businessId: business._id, dsiId: Number(row.Id) },
        update: { $set: { legacyDsi: row } },
      } }), db.collection('customers'));
    suppliersCopied = await copyChunks(
      db.collection('dsi_proveedores').find({ businessId: business._id }),
      row => ({ updateOne: {
        filter: { businessId: business._id, dsiId: Number(row.Id) },
        update: { $set: { legacyDsi: row } },
      } }), db.collection('suppliers'));

    purchasesCopied = await copyChunks(
      db.collection('dsi_compras').find({ businessId: business._id }),
      row => {
        const supplier = suppliersByDsiId.get(Number(row.IdEntidad));
        const date = dateValue(row.Fecha);
        const total = Math.abs(Number(row.ImpTotal ?? 0));
        if (!Number.isFinite(total) || !date) throw Error('Compra DSI inválida: ' + row.IdMovimiento);
        return { updateOne: {
          filter: { _id: row._id, businessId: business._id },
          update: { $set: {
            ...row, businessId: business._id, source: 'dsi', dsiMovementId: Number(row.IdMovimiento),
            supplier: supplier?.Nombre ?? `Proveedor #${row.IdEntidad}`,
            ...(supplier?._id ? { supplierId: supplier._id } : {}),
            purchaseNumber: Number(row.Numero) > 0 ? Number(row.Numero) : undefined,
            invoiceNumber: `${row.comprobante ?? row.Tipo ?? 'DSI'} ${row.Numero ?? row.IdMovimiento}`,
            total, createdAt: date, updatedAt: date, legacyDsi: row,
          } }, upsert: true,
        } };
      }, db.collection('purchases'));

    shiftsCopied = await copyChunks(
      db.collection('dsi_cajas').find({ businessId: business._id }),
      row => {
        const openedAt = dateValue(row.Apertura);
        const closedAt = dateValue(row.Cierre);
        if (!openedAt) throw Error('Turno DSI sin apertura válida: ' + row.Id);
        return { updateOne: {
          filter: { _id: row._id, businessId: business._id },
          update: { $set: {
            ...row, businessId: business._id, source: 'dsi', dsiId: Number(row.Id),
            operatorName: String(row.Usuario ?? ''), status: 'closed',
            openingCash: Math.max(0, Number(row.AperturaCaja ?? 0)),
            expectedCash: 0, actualCash: row.CierreCaja == null ? undefined : Math.max(0, Number(row.CierreCaja)),
            salesCount: 0, salesTotal: 0, paymentTotals: zeroTotals(), supplierPaymentTotals: zeroTotals(), supplierPayments: [],
            openedAt, ...(closedAt ? { closedAt } : {}), createdAt: openedAt, updatedAt: closedAt ?? openedAt,
            legacyDsi: row,
          } }, upsert: true,
        } };
      }, db.collection('cashregistersessions'));

    receiptsCopied = await copyChunks(
      db.collection('dsi_recibos').find({ businessId: business._id }),
      row => ({ updateOne: {
        filter: { _id: row._id, businessId: business._id },
        update: { $set: { ...row, businessId: business._id, source: 'dsi', dsiMovementId: Number(row.IdMovimiento) } },
        upsert: true,
      } }), db.collection('receipts'));

    const expected = {
      customers: await db.collection('dsi_clientes').countDocuments({ businessId: business._id }),
      suppliers: await db.collection('dsi_proveedores').countDocuments({ businessId: business._id }),
      purchases: await db.collection('dsi_compras').countDocuments({ businessId: business._id }),
      shifts: await db.collection('dsi_cajas').countDocuments({ businessId: business._id }),
      receipts: await db.collection('dsi_recibos').countDocuments({ businessId: business._id }),
    };
    const actual = {
      customers: await db.collection('customers').countDocuments({ businessId: business._id, dsiId: { $exists: true }, legacyDsi: { $exists: true } }),
      suppliers: await db.collection('suppliers').countDocuments({ businessId: business._id, dsiId: { $exists: true }, legacyDsi: { $exists: true } }),
      purchases: await db.collection('purchases').countDocuments({ businessId: business._id, source: 'dsi' }),
      shifts: await db.collection('cashregistersessions').countDocuments({ businessId: business._id, source: 'dsi' }),
      receipts: await db.collection('receipts').countDocuments({ businessId: business._id, source: 'dsi' }),
    };
    if (Object.keys(expected).some(key => expected[key] !== actual[key])) {
      throw Error('Conteos de unificación no coinciden: ' + JSON.stringify({ expected, actual }));
    }

    for (const name of dsiNames) await db.collection(name).drop();
    console.log(JSON.stringify({ databaseName, copied: { customersCopied, suppliersCopied, purchasesCopied, shiftsCopied, receiptsCopied }, droppedCollections: dsiNames }, null, 2));
  } finally {
    await client.close();
  }
}

main().catch(error => { console.error('Unificación DSI falló:', error.message); process.exitCode = 1; });
