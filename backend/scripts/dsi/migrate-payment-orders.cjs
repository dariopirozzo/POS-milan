const { createHash } = require('node:crypto');
const path = require('node:path');
const { mongo: { MongoClient } } = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });
const mongoUri = process.env.MONGODB_URI;
if (!mongoUri) throw Error('Configurá MONGODB_URI en backend/.env o en el entorno.');
const databaseName = new URL(mongoUri).pathname.slice(1) || 'pos-milan';

function buildPaymentOrders(rows, suppliers, businessId) {
  const movements = new Map(rows.map(row => [row.IdMovimiento, row]));
  if (movements.size !== rows.length) throw Error('Hay movimientos DSI repetidos');
  const records = [];
  const cleanup = [];
  let links = 0;
  for (const purchase of rows) {
    if (!Object.hasOwn(purchase, 'imputaciones')) continue;
    cleanup.push(purchase._id);
    const amounts = new Map();
    for (const link of purchase.imputaciones ?? []) {
      const movement = movements.get(link.IdImputacion);
      if (purchase.Tipo !== 'F' || link.Tipo !== 'P' || movement?.Tipo !== 'P' ||
          movement.IdEntidad !== purchase.IdEntidad ||
          (link.IdVenta != null && link.IdVenta !== purchase.IdMovimiento) ||
          !Number.isFinite(link.Importe) || link.Importe < 0) {
        throw Error('Imputación DSI inválida en la factura ' + purchase.IdMovimiento);
      }
      const current = amounts.get(movement.IdMovimiento) ?? { amount: 0, count: 0 };
      current.amount += link.Importe;
      current.count++;
      amounts.set(movement.IdMovimiento, current);
      links++;
    }
    for (const [movementId, { amount, count }] of amounts) {
      const movement = movements.get(movementId);
      const purchaseId = String(purchase.IdMovimiento);
      const supplier = suppliers.get(purchase.IdEntidad);
      const dsiNumber = String(movement.Numero ?? movementId);
      const date = new Date(movement.Fecha);
      if (!Number.isFinite(+date) || !Number.isFinite(amount)) throw Error('Orden DSI inválida: ' + movementId);
      const _id = createHash('sha256').update(`${businessId}:dsi:${purchaseId}:${movementId}`).digest('hex');
      records.push({
        _id, businessId, source: 'dsi', purchaseId, dsiMovementId: movementId, dsiNumber,
        ...(movement.FechaBaja ? { dsiCancelled: true } : {}),
        ...(count > 1 ? { dsiAllocationCount: count } : {}),
        number: /^\d{1,12}$/.test(dsiNumber) ? Number(dsiNumber) : 0,
        date, supplier: supplier?.name ?? `Proveedor #${purchase.IdEntidad}`,
        ...(supplier ? { supplierId: supplier._id } : {}),
        purchaseDocument: String(purchase.comprobante ?? 'Factura'),
        purchaseNumber: String(purchase.Numero ?? ''), amount,
      });
    }
  }
  return { records, cleanup, links };
}

async function migratePaymentOrders(client, db, businessId, { dryRun = false } = {}) {
  const purchases = db.collection('purchases');
  const orders = db.collection('paymentorders');
  const session = client.startSession();
  try {
    return await session.withTransaction(async () => {
      const rows = await purchases.find({ businessId, source: 'dsi' }, {
        session,
        projection: { IdMovimiento: 1, IdEntidad: 1, Tipo: 1, Fecha: 1, FechaBaja: 1, Numero: 1, comprobante: 1, imputaciones: 1 },
      }).toArray();
      const suppliers = new Map((await db.collection('suppliers').find({ businessId, dsiId: { $exists: true } }, { session }).toArray())
        .map(supplier => [supplier.dsiId, supplier]));
      const { records, cleanup, links } = buildPaymentOrders(rows, suppliers, businessId);
      if (!dryRun) {
        if (records.length) {
          await orders.bulkWrite(records.map(({ _id, ...fields }) => ({
            updateOne: { filter: { _id, ...fields }, update: { $setOnInsert: fields }, upsert: true },
          })), { session });
        }
        if (cleanup.length) {
          const result = await purchases.updateMany(
            { businessId, source: 'dsi', _id: { $in: cleanup } }, { $unset: { imputaciones: '' } }, { session },
          );
          if (result.modifiedCount !== cleanup.length) throw Error('No se pudieron limpiar todas las imputaciones');
        }
      }
      return { links, orders: records.length, purchasesToClean: cleanup.length };
    });
  } finally {
    await session.endSession();
  }
}

module.exports = { buildPaymentOrders, migratePaymentOrders };

if (require.main === module) {
  const [mode] = process.argv.slice(2);
  async function main() {
    if (!['--validar', '--aplicar'].includes(mode)) throw Error('Uso: node scripts/dsi/migrate-payment-orders.cjs --validar|--aplicar');
    const client = new MongoClient(mongoUri, { serverSelectionTimeoutMS: 10000 });
    try {
      await client.connect();
      const db = client.db(databaseName);
      for (const businessId of await db.collection('purchases').distinct('businessId', { source: 'dsi' })) {
        console.log(await migratePaymentOrders(client, db, businessId, { dryRun: mode === '--validar' }));
      }
    } finally {
      await client.close();
    }
  }
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
