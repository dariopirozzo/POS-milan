const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { openSync, closeSync, writeSync, createReadStream, readFileSync, renameSync, writeFileSync } = require('node:fs');
const { createInterface } = require('node:readline');
const path = require('node:path');
const { MongoClient, ObjectId, BSON: { EJSON } } = require('mongodb');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
process.umask(0o077);

const history = { source: 'dsi' };
const historicalStock = { reason: 'ADJUSTMENT', originalMovementId: { $type: 'number' } };
const batchSize = 500;

async function* batches(collection, filter, projection, limit = batchSize) {
  let last;
  for (;;) {
    const page = await collection.find({ ...filter, ...(last ? { _id: { $gt: last } } : {}) }, { projection })
      .sort({ _id: 1 }).hint({ _id: 1 }).limit(limit).toArray();
    if (!page.length) return;
    yield page;
    last = page.at(-1)._id;
  }
}

async function archiveStock(db, directory) {
  const name = path.join(directory, 'ajustes-stock-historicos.ejson');
  const temporary = name + '.tmp';
  const handle = openSync(temporary, 'wx', 0o600);
  const hash = createHash('sha256');
  let count = 0;
  try {
    for await (const row of db.collection('stockmovements').find(historicalStock).sort({ _id: 1 })) {
      const line = EJSON.stringify(row, { relaxed: false }) + '\n';
      writeSync(handle, line);
      hash.update(line);
      count++;
    }
  } finally {
    closeSync(handle);
  }
  if (count !== await db.collection('stockmovements').countDocuments(historicalStock)) throw Error('El archivo de stock no concilia');
  if (!count) throw Error('No hay ajustes históricos para archivar');
  renameSync(temporary, name);
  writeFileSync(name + '.json', JSON.stringify({ count, sha256: hash.digest('hex') }, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  console.log('Ajustes archivados', count);
}

async function removeArchivedStock(db, directory) {
  const file = path.join(directory, 'ajustes-stock-historicos.ejson');
  const manifest = JSON.parse(readFileSync(file + '.json', 'utf8'));
  const hash = createHash('sha256');
  let rows = 0;
  const archived = [];
  for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
    hash.update(line + '\n');
    rows++;
    const row = EJSON.parse(line);
    if (typeof row.originalMovementId !== 'number' || row.reason !== 'ADJUSTMENT' || !ObjectId.isValid(row._id)) {
      throw Error('El archivo incluye un movimiento incompatible');
    }
    archived.push(row._id);
  }
  if (rows !== manifest.count || hash.digest('hex') !== manifest.sha256 || new Set(archived.map(String)).size !== rows) {
    throw Error('El archivo de stock no se pudo verificar');
  }
  const collection = db.collection('stockmovements');
  let deleted = 0;
  for (let i = 0; i < archived.length; i += 1500) {
    const result = await collection.deleteMany({ ...historicalStock, _id: { $in: archived.slice(i, i + 1500) } });
    deleted += result.deletedCount;
  }
  console.log('Ajustes históricos retirados de Atlas', deleted);
  if (await collection.countDocuments(historicalStock) !== 0) throw Error('Quedan ajustes históricos por archivar');
}

function historicalItem(sale, line) {
  if (![line.Renglon, line.ImpUnitario, line.ImpNeto, line.Cantidad].every(Number.isFinite)) {
    throw Error('Renglón sin importes originales: ' + sale.IdMovimiento);
  }
  const key = JSON.stringify([String(sale.businessId), 'saleitems', sale.IdMovimiento, line.Renglon]);
  return {
    updateOne: {
      filter: { _id: new ObjectId(createHash('sha256').update(key).digest('hex').slice(0, 24)),
        saleId: sale._id, productCode: String(line.CodArticulo).trim(), quantity: line.Cantidad },
      update: { $set: { lineNumber: line.Renglon, unitNet: line.ImpUnitario, net: line.ImpNeto,
        ...(typeof line.Descripcion === 'string' ? { historicalDescription: line.Descripcion } : {}),
        ...(line.ImpInt ? { internalTax: line.ImpInt } : {}) } },
    },
  };
}

async function compactSales(db, limit) {
  const sales = db.collection('sales');
  const items = db.collection('saleitems');
  let count = 0;
  let lines = 0;
  for await (const page of batches(sales, { ...history, detalle: { $exists: true } },
    { businessId: 1, IdMovimiento: 1, detalle: 1 }, limit ?? batchSize)) {
    const updates = page.flatMap(row => (row.detalle ?? []).map(line => historicalItem(row, line)));
    if (updates.length) {
      const result = await items.bulkWrite(updates, { ordered: false });
      if (result.matchedCount !== updates.length) throw Error('Hay renglones de venta sin correspondencia. Se conserva el detalle del lote.');
    }
    const result = await sales.updateMany({ ...history, _id: { $in: page.map(row => row._id) }, detalle: { $exists: true } },
      { $unset: { detalle: '', receiptAllocations: '' } });
    if (result.matchedCount !== page.length) throw Error('Cambió el lote de ventas durante la optimización');
    count += result.modifiedCount;
    lines += updates.length;
    if (count % 10000 < page.length) console.log('Ventas compactadas', count, 'renglones', lines);
    if (limit) break;
  }
  console.log('Ventas compactadas', count, 'renglones', lines);
}

async function pruneCopies(db, receiptsOnly) {
  const targets = [
    ['receipts', { $or: [{ payments: { $exists: true } }, { allocations: { $exists: true } }] },
      { payments: '', allocations: '' }],
    ['sales', { receiptAllocations: { $exists: true } }, { receiptAllocations: '' }],
  ];
  for (const [name, filter, unset] of targets) {
    if (receiptsOnly && name !== 'receipts') continue;
    let changed = 0;
    const collection = db.collection(name);
    for await (const page of batches(collection, { ...history, ...filter }, { _id: 1 }, 1500)) {
      const result = await collection.updateMany({ ...history, _id: { $in: page.map(row => row._id) } }, { $unset: unset });
      changed += result.modifiedCount;
    }
    console.log('Copias derivadas retiradas', name, changed);
  }
}

async function main() {
  const [directory, target, mode] = process.argv.slice(2);
  if (!directory || !['atlas', 'ensayo'].includes(target) || !['archivar', 'retirar-stock', 'compactar-ventas', 'muestra', 'retirar-copias', 'retirar-copias-cobros'].includes(mode)) {
    throw Error('Modo de compactación desconocido');
  }
  const atlas = target === 'atlas';
  const port = atlas ? null : execFileSync('docker', ['port', 'milan-nivelacion-ensayo', '27017/tcp'], { encoding: 'utf8' }).trim();
  const uri = atlas ? process.env.MONGODB_URI : 'mongodb://' + port;
  const url = new URL(uri);
  if (atlas && (url.hostname !== 'cluster0.f24h1wv.mongodb.net' || url.pathname !== '/pos-milan')) throw Error('Destino Atlas inesperado');
  if (!atlas && !/^127\.0\.0\.1:\d+$/.test(port)) throw Error('Destino de ensayo inesperado');
  if (atlas && mode !== 'archivar') {
    const proof = JSON.parse(readFileSync(path.join(directory, 'respaldo-verificado.json'), 'utf8'));
    if (proof.archive !== 'atlas-antes-de-optimizar.archive.gz' ||
        createHash('sha256').update(readFileSync(path.join(directory, proof.archive))).digest('hex') !== proof.sha256) {
      throw Error('Falta el respaldo verificado');
    }
  }
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 12000, compressors: ['zlib'] });
  try {
    const db = client.db(atlas ? 'pos-milan' : 'milan_antes_optimizacion');
    if (mode === 'archivar') await archiveStock(db, directory);
    else if (mode === 'retirar-stock') await removeArchivedStock(db, directory);
    else if (mode === 'retirar-copias' || mode === 'retirar-copias-cobros') await pruneCopies(db, mode === 'retirar-copias-cobros');
    else await compactSales(db, mode === 'muestra' ? 35 : undefined);
  } finally {
    await client.close();
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
