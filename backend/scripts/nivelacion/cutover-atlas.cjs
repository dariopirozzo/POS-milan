const { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const path = require('node:path');
const { MongoClient, BSON: { EJSON } } = require('mongodb');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const stage = 'nivelacion_20261204__';
const rollback = 'nivelacion_anterior_20261204__';
const dbName = 'pos-milan';
const releasedCollections = ['sales', 'receipts'];

async function inventory(db) {
  return new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map(({ name }) => name));
}

async function chunks(items, action, size = 4) {
  for (let i = 0; i < items.length; i += size) {
    const results = await Promise.allSettled(items.slice(i, i + size).map(action));
    const failures = results.filter(result => result.status === 'rejected');
    if (failures.length) throw new AggregateError(failures.map(result => result.reason), 'Falló un grupo de operaciones');
  }
}

async function rename(db, from, to) {
  await db.admin().command({
    renameCollection: dbName + '.' + from,
    to: dbName + '.' + to,
    dropTarget: false,
    writeConcern: { w: 'majority' },
  });
}

async function verifyIdentity(db, plan) {
  const [users, business] = await Promise.all([
    db.collection('users').find({}, { projection: { businessId: 1 } }).limit(2).toArray(),
    db.collection('businesses').findOne({ _id: plan.businessId }, { projection: { barcodeRevision: 1 } }),
  ]);
  if (!business || users.length !== 1 || !plan.businessId.equals(users[0].businessId)) {
    throw Error('El usuario y el comercio difieren del plan');
  }
  return { userId: users[0]._id, barcodeRevision: business.barcodeRevision };
}

async function verifyLots(db, plan, prefix) {
  const collation = options => Object.fromEntries(Object.entries(options ?? {})
    .filter(([key]) => key !== 'version').sort(([left], [right]) => left.localeCompare(right)));
  const names = await inventory(db);
  const selected = Object.entries(plan.collections).filter(([, lot]) => lot.file);
  await chunks(selected, async ([name, lot]) => {
    const expected = prefix + name;
    if (!names.has(expected)) throw Error('Colección faltante: ' + expected);
    const collection = db.collection(expected);
    const [count, indexes] = await Promise.all([collection.estimatedDocumentCount(), collection.indexes()]);
    const equivalent = lot.indexes.every(index => indexes.some(actual =>
      index.name === actual.name && JSON.stringify(index.key) === JSON.stringify(actual.key) &&
      Boolean(index.unique) === Boolean(actual.unique) &&
      JSON.stringify(index.partialFilterExpression) === JSON.stringify(actual.partialFilterExpression) &&
      JSON.stringify(collation(index.collation)) === JSON.stringify(collation(actual.collation))));
    if (count !== lot.count || !equivalent) throw Error('Conteo o índice distinto en ' + expected + ' (' + count + '/' + lot.count + ')');
  });
  console.log('Conteos e índices comprobados:', selected.length);
}

async function verifyBalances(db, prefix) {
  const aggregate = (collection, pipeline) => db.collection(prefix + collection).aggregate(pipeline, { maxTimeMS: 120000 }).next();
  const toUnits = value => ({ $round: [{ $multiply: [value, 10000] }, 0] });
  const [sales, stock, purchases, receipts] = await Promise.all([
    aggregate('sales', [{ $match: { status: 'completed' } }, { $group: {
      _id: null, count: { $sum: 1 }, amount: { $sum: toUnits({ $multiply: ['$total', '$Signo'] }) },
    } }]),
    aggregate('products', [{ $group: { _id: null, units: { $sum: '$stock' }, price: { $sum: '$price' } } }]),
    aggregate('purchases', [{ $match: { Tipo: 'F', FechaBaja: null } }, { $group: {
      _id: null, count: { $sum: 1 }, amount: { $sum: toUnits('$total') },
    } }]),
    aggregate('receipts', [{ $unwind: '$pagos' }, { $group: {
      _id: null, count: { $sum: 1 }, amount: { $sum: toUnits('$pagos.Importe') },
    } }]),
  ]);
  if (sales?.count !== 136971 || sales.amount !== 16987418039800 || stock?.units !== 31548 ||
      stock.price !== 138926147 || purchases?.count !== 546 || purchases.amount !== 78454909669600 ||
      receipts?.count !== 138017 || receipts.amount !== 17217334926900) throw Error('Los saldos de Atlas difieren de SQL Server');
  console.log(JSON.stringify({ ventas: sales.count, neto: sales.amount / 10000, stock: stock.units,
    compras: purchases.amount / 10000, cobros: receipts.amount / 10000 }));
}

async function rollbackChanges(db, names, released = []) {
  const current = await inventory(db);
  for (const name of names) {
    if (released.includes(name)) {
      if (current.has(name) && !current.has(stage + name)) await rename(db, name, stage + name);
      continue;
    }
    if (!current.has(rollback + name)) continue;
    if (current.has(name)) await rename(db, name, stage + name);
    await rename(db, rollback + name, name);
  }
  console.log('Colecciones previas restituidas');
}

function verifiedBackup(directory) {
  const proof = EJSON.parse(readFileSync(path.join(directory, 'atlas-reversion-verificada.json'), 'utf8'));
  const archive = readFileSync(path.join(directory, 'atlas-corte-anterior.archive.gz'));
  if (createHash('sha256').update(archive).digest('hex') !== proof.sha256) throw Error('El respaldo verificado cambió');
  return proof;
}

async function apply(db, plan, directory, released) {
  const file = path.join(directory, 'corte-atlas.json');
  const identity = await verifyIdentity(db, plan);
  const names = Object.keys(plan.collections).filter(name => plan.collections[name].file);
  const before = await inventory(db);
  if ([...before].some(name => !Object.hasOwn(plan.collections, name) && !names.some(expected => name === stage + expected)) ||
      names.some(name => before.has(name) === released.includes(name) || !before.has(stage + name))) {
    throw Error('Atlas tiene colecciones que no corresponden al estado anterior al corte');
  }
  await verifyLots(db, plan, stage);
  await verifyBalances(db, stage);
  const exact = released.length ? verifiedBackup(directory) : undefined;
  const oldCounts = Object.fromEntries(await Promise.all(names.map(async name =>
    [name, exact ? exact.counts[name] : await db.collection(name).estimatedDocumentCount()])));
  writeFileSync(file, EJSON.stringify({ identity, oldCounts, released, date: new Date() }, { relaxed: true }, 2), { flag: 'wx', mode: 0o600 });

  try {
    const counters = await db.collection('sequencecounters').find({ businessId: plan.businessId }).toArray();
    for (const { key, value } of counters) {
      const result = await db.collection(stage + 'sequencecounters').updateOne({ businessId: plan.businessId, key }, { $max: { value } });
      if (!result.matchedCount) throw Error('Hay un contador activo sin lote: ' + key);
    }
    // Cada nombre de producción primero se guarda bajo un nombre de reversión.
    for (const name of names) {
      if (!released.includes(name)) await rename(db, name, rollback + name);
      await rename(db, stage + name, name);
      console.log('Reemplazada', name);
    }
    await verifyLots(db, plan, '');
    await verifyBuffersAbsent(db, names, released);
    if (await db.collection('cashregistersessions').countDocuments({ status: 'open' })) throw Error('Hay una caja operativa abierta');
    const currentIdentity = await verifyIdentity(db, plan);
    if (!identity.userId.equals(currentIdentity.userId)) throw Error('Cambió el usuario');
    await db.collection('businesses').updateOne({ _id: plan.businessId }, { $inc: { barcodeRevision: 1 } });
  } catch (error) {
    await rollbackChanges(db, names, released);
    throw error;
  }
}

async function verifyBuffersAbsent(db, names, released) {
  const current = await inventory(db);
  if (names.some(name => current.has(stage + name) || current.has(rollback + name) === released.includes(name))) {
    throw Error('El intercambio de colecciones quedó incompleto');
  }
}

async function main() {
  const [dir, mode, ...rest] = process.argv.slice(2);
  if (!dir || !['validar-temporales', 'liberar-espacio', 'recuperar-espacio', 'aplicar', 'aplicar-con-espacio-liberado', 'verificar', 'limpiar', 'revertir'].includes(mode) || rest.length) {
    throw Error('Modo de corte desconocido');
  }
  const directory = path.resolve(dir);
  const plan = EJSON.parse(readFileSync(path.join(directory, 'lotes/manifest.json'), 'utf8'));
  const uri = process.env.MONGODB_URI;
  const target = new URL(uri);
  if (target.protocol !== 'mongodb+srv:' || target.hostname !== 'cluster0.f24h1wv.mongodb.net' ||
      target.pathname !== '/' + dbName || plan.destination !== dbName) throw Error('El URI difiere del destino autorizado');
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
  try {
    const db = client.db(dbName);
    if (mode === 'liberar-espacio') {
      const proof = verifiedBackup(directory);
      if (!proof.beforeRelease) throw Error('Falta el respaldo completo tomado durante la pausa');
      await verifyIdentity(db, plan);
      const names = await inventory(db);
      for (const name of releasedCollections) {
        if (!names.has(name) || !names.has(stage + name) ||
            await db.collection(name).estimatedDocumentCount() !== proof.counts[name]) {
          throw Error('No se pudo verificar la colección previa y su lote temporal: ' + name);
        }
      }
      for (const name of releasedCollections) {
        await db.collection(name).drop();
        console.log('Espacio liberado tras respaldar', name);
      }
    } else if (mode === 'recuperar-espacio') {
      const proof = verifiedBackup(directory);
      if (!proof.beforeRelease) throw Error('Falta el respaldo completo del corte');
      const remaining = await inventory(db);
      const missing = releasedCollections.filter(name => !remaining.has(name));
      if (!missing.length) return;
      const temporary = Object.keys(plan.collections).map(name => stage + name).filter(name => remaining.has(name));
      await chunks(temporary, async name => { await db.collection(name).drop(); });
      const config = mkdtempSync(path.join(directory, 'tools-recovery-'));
      try {
        const file = path.join(config, 'atlas.yml');
        writeFileSync(file, JSON.stringify({ uri }), { mode: 0o600 });
        execFileSync('mongorestore', ['--config=' + file, '--archive=' + path.join(directory, 'atlas-corte-anterior.archive.gz'),
          '--gzip', '--stopOnError', ...missing.map(name => '--nsInclude=pos-milan.' + name)], { stdio: 'inherit' });
      } finally {
        rmSync(config, { recursive: true, force: true });
      }
      for (const name of missing) {
        if (await db.collection(name).countDocuments() !== proof.counts[name]) throw Error('La reversión no concilia: ' + name);
      }
    } else if (mode === 'aplicar' || mode === 'aplicar-con-espacio-liberado') {
      if (!statSync(path.join(directory, 'atlas-antes.archive.gz')).size) throw Error('Falta el respaldo previo');
      await apply(db, plan, directory, mode === 'aplicar' ? [] : releasedCollections);
    } else if (mode === 'limpiar') {
      const exact = verifiedBackup(directory);
      const before = EJSON.parse(readFileSync(path.join(directory, 'corte-atlas.json'), 'utf8'));
      if (Object.entries(before.oldCounts).some(([name, value]) => exact.counts[name] !== value)) throw Error('El respaldo del corte no concilia');
      const names = await inventory(db);
      await chunks(Object.keys(before.oldCounts), async name => {
        if (names.has(rollback + name)) await db.collection(rollback + name).drop();
      });
      const remaining = await inventory(db);
      if ([...remaining].some(name => !Object.hasOwn(plan.collections, name)) ||
          remaining.size !== Object.keys(plan.collections).length) throw Error('Inventario final inesperado');
      console.log('Atlas conserva solo las', remaining.size, 'colecciones de POS Milan');
    } else if (mode === 'revertir') {
      const before = EJSON.parse(readFileSync(path.join(directory, 'corte-atlas.json'), 'utf8'));
      await rollbackChanges(db, Object.keys(before.oldCounts), before.released);
    } else {
      await verifyIdentity(db, plan);
      await verifyLots(db, plan, mode === 'validar-temporales' ? stage : '');
      await verifyBalances(db, mode === 'validar-temporales' ? stage : '');
    }
  } finally {
    await client.close();
  }
}

main().catch(error => {
  console.error(error.message);
  if (error instanceof AggregateError) error.errors.forEach(cause => console.error(cause.message));
  process.exitCode = 1;
});
