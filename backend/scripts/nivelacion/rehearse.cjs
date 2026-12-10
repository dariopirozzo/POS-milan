const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { createReadStream } = require('node:fs');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { createInterface } = require('node:readline');
const { MongoClient, BSON: { EJSON } } = require('mongodb');

async function verifyFile(directory, name, lot) {
  if (lot.file !== name + '.ndjson' || !Number.isSafeInteger(lot.count) || lot.count < 0) {
    throw Error('Metadatos de lote inválidos: ' + name);
  }
  const file = path.join(directory, lot.file);
  const digest = createHash('sha256');
  let count = 0;
  for await (const chunk of createReadStream(file)) {
    digest.update(chunk);
    for (let offset = chunk.indexOf(10); offset !== -1; offset = chunk.indexOf(10, offset + 1)) count++;
  }
  if (count !== lot.count || digest.digest('hex') !== lot.sha256) throw Error('Lote alterado: ' + name);
  return file;
}

async function loadCollection(db, directory, name, lot, plan) {
  for (const dependency of lot.dependsOn) {
    const expected = plan.collections[dependency].count;
    if (expected !== undefined && await db.collection(dependency).countDocuments() !== expected) {
      throw Error('Cargá primero la dependencia ' + dependency);
    }
  }
  if (!lot.file) {
    // El ensayo evita copiar credenciales y configuración fiscal de Atlas.
    if (!(await db.listCollections({ name }).hasNext())) await db.createCollection(name);
    if (name === 'businesses') {
      await db.collection(name).updateOne({ _id: plan.businessId }, {
        $setOnInsert: { name: 'Milan (ensayo)', address: 'Ensayo local', taxRate: 21 },
      }, { upsert: true });
    }
    console.log(name, lot.action);
    return;
  }
  const file = await verifyFile(directory, name, lot);
  if (!(await db.listCollections({ name }).hasNext())) await db.createCollection(name);
  const collection = db.collection(name);
  if (lot.indexes.length) await collection.createIndexes(lot.indexes);
  if (lot.count > 0) {
    const reader = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
    let batch = [];
    const flush = async () => {
      if (batch.length) await collection.bulkWrite(batch, { ordered: true });
      batch = [];
    };
    try {
      for await (const line of reader) {
        const replacement = EJSON.parse(line);
        if (replacement._id == null) throw Error('Documento sin _id en ' + name);
        batch.push({ replaceOne: { filter: { _id: replacement._id }, replacement, upsert: true } });
        if (batch.length === 750) await flush();
      }
      await flush();
    } finally {
      reader.close();
    }
  }
  const persisted = await collection.countDocuments();
  if (persisted !== lot.count) throw Error('Diferencia de conteo en ' + name + ': ' + persisted + '/' + lot.count);
  console.log(name, persisted);
}

async function validate(db, plan) {
  const actualCollections = (await db.listCollections({}, { nameOnly: true }).toArray()).map(({ name }) => name);
  if (actualCollections.length !== Object.keys(plan.collections).length ||
      actualCollections.some(name => !Object.hasOwn(plan.collections, name))) throw Error('Inventario de colecciones distinto al plan');
  for (const [name, lot] of Object.entries(plan.collections)) {
    if (lot.count !== undefined && await db.collection(name).countDocuments() !== lot.count) throw Error('Conteo inesperado: ' + name);
  }
  const foreignKeys = [
    ['products', 'supplierId', 'suppliers'],
    ['sales', 'customerId', 'customers'],
    ['receipts', 'customerId', 'customers'],
    ['receipts', 'allocations.saleId', 'sales'],
    ['saleitems', 'saleId', 'sales'],
    ['saleitems', 'productId', 'products'],
    ['purchases', 'supplierId', 'suppliers'],
    ['purchaseitems', 'purchaseId', 'purchases'],
    ['purchaseitems', 'productId', 'products'],
    ['paymentorders', 'purchaseRef', 'purchases'],
    ['paymentorders', 'supplierId', 'suppliers'],
    ['stockmovements', 'productId', 'products'],
  ];
  for (const [table, field, referenced] of foreignKeys) {
    const missing = await db.collection(table).aggregate([
      { $match: { [field]: { $exists: true } } },
      { $project: { refs: { $cond: [{ $isArray: '$' + field }, '$' + field, ['$' + field]] } } },
      { $lookup: { from: referenced, localField: 'refs', foreignField: '_id', as: 'matched' } },
      { $match: { $expr: { $not: [{ $setEquals: ['$refs', '$matched._id'] }] } } },
      { $limit: 1 },
    ]).hasNext();
    if (missing) throw Error('Referencia sin destino: ' + table + '.' + field);
  }
  const [sales] = await db.collection('sales').aggregate([
    { $match: { status: 'completed' } },
    { $group: { _id: null, count: { $sum: 1 }, signedUnits: { $sum: { $round: [{ $multiply: ['$total', '$Signo', 10000] }, 0] } } } },
  ]).toArray();
  const salesGroups = Object.entries(plan.stats.sales).filter(([name]) => name !== 'canceladas').map(([, value]) => value);
  if (sales.count !== salesGroups.reduce((count, group) => count + group.count, 0) ||
      sales.signedUnits !== salesGroups.reduce((sum, group) => sum + group.amountUnits, 0)) throw Error('Diferencia en el neto de ventas');
  const [stock] = await db.collection('products').aggregate([
    { $group: { _id: null, units: { $sum: '$stock' }, priceSum: { $sum: '$price' } } },
  ]).toArray();
  const openCash = await db.collection('cashregistersessions').countDocuments({ status: 'open' });
  if (openCash) throw Error('El corte dejó cajas operativas abiertas');
  console.log(JSON.stringify({ collections: actualCollections.length, foreignKeys: foreignKeys.length,
    completedSales: sales.count, netSales: sales.signedUnits / 10000, stockUnits: stock.units, priceSum: stock.priceSum, openCash }));
}

async function main() {
  const [workspace, command, ...rest] = process.argv.slice(2);
  if (!workspace || !command || rest.length) throw Error('Uso: node backend/scripts/nivelacion/rehearse.cjs DIRECTORIO_DEL_CORTE COLECCIÓN|--todo|--verificar');
  const directory = path.resolve(workspace, 'lotes');
  const plan = EJSON.parse(await readFile(path.join(directory, 'manifest.json'), 'utf8'));
  const port = execFileSync('docker', ['port', 'milan-nivelacion-ensayo', '27017/tcp'], { encoding: 'utf8' }).trim();
  if (!/^127\.0\.0\.1:\d+$/.test(port)) throw Error('El ensayo requiere un contenedor accesible solo en loopback');
  const client = new MongoClient('mongodb://' + port, { serverSelectionTimeoutMS: 5000 });
  try {
    const db = client.db('milan_nivelacion_ensayo');
    if (command === '--verificar') return await validate(db, plan);
    const selected = command === '--todo' ? Object.entries(plan.collections) : [[command, plan.collections[command]]];
    for (const [name, lot] of selected) {
      if (!/^[a-z][a-z_]+$/.test(name) || !Object.hasOwn(plan.collections, name)) throw Error('Colección desconocida: ' + name);
      await loadCollection(db, directory, name, lot, plan);
    }
    if (command === '--todo') await validate(db, plan);
  } finally {
    await client.close();
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
