const { execFileSync } = require('node:child_process');
const { mkdir } = require('node:fs/promises');
const path = require('node:path');
const { MongoClient } = require('mongoose').mongo;
const dotenv = require('dotenv');

const root = path.resolve(__dirname, '../../..');
const backend = path.resolve(root, 'backend');
dotenv.config({ path: path.join(backend, '.env') });
if (!process.env.MONGODB_URI) throw Error('Configurá MONGODB_URI en backend/.env o en el entorno.');
const targetUrl = new URL(process.env.MONGODB_URI);
if (!targetUrl.pathname || targetUrl.pathname === '/') targetUrl.pathname = '/pos-milan';
const mongoUri = targetUrl.toString();
const databaseName = targetUrl.pathname.slice(1);
const stages = ['productos', 'cajas', 'ventas', 'clientes', 'proveedores', 'compras'];
const mode = process.argv.includes('--validar') ? '--validar' : '--aplicar';

function run(command, args, options = {}) {
  execFileSync(command, args, { cwd: root, stdio: 'inherit', env: process.env, ...options });
}

async function connect() {
  const client = new MongoClient(mongoUri, { serverSelectionTimeoutMS: 10000 });
  await client.connect();
  return client;
}

async function clearImportedData(db) {
  const protectedCollections = new Set(['businesses', 'users']);
  const collections = await db.listCollections({}, { nameOnly: true }).toArray();
  const removed = [];
  for (const { name } of collections) {
    if (name.startsWith('system.') || protectedCollections.has(name)) continue;
    if (name === 'dsi_ventas') {
      await db.collection(name).drop();
      removed.push({ name, dropped: true });
      continue;
    }
    const result = await db.collection(name).deleteMany({});
    removed.push({ name, deleted: result.deletedCount });
  }
  return removed;
}

async function main() {
  if (process.argv.slice(2).some(arg => arg !== '--validar' && arg !== '--aplicar') || process.argv.slice(2).length > 1) {
    throw Error('Uso: npm run recover [-- --validar|--aplicar]');
  }
  if (!databaseName || ['admin', 'local', 'config'].includes(databaseName)) throw Error('MONGODB_URI debe apuntar a una base de datos de Milan, no a una base del sistema.');

  console.log('Origen: copia SQL Server DSIMarket_Revision (contenedor dsi-sql-revision)');
  console.log('Destino:', databaseName, '| modo:', mode);
  run('python3', [path.join(backend, 'scripts/dsi/export.py')]);

  const client = await connect();
  try {
    const db = client.db(databaseName);
    const businesses = await db.collection('businesses').find({}, { projection: { _id: 1 } }).limit(2).toArray();
    const users = await db.collection('users').countDocuments({});
    if (businesses.length > 1) throw Error('Se necesita como máximo un comercio configurado en Mongo.');
    if (!businesses.length && users) throw Error('Hay usuarios sin comercio. Revisá el destino antes de recuperar.');
  } finally {
    await client.close();
  }

  process.env.DSI_RECOVER_WIPE = 'true';
  for (const stage of stages) run('node', [path.join(backend, 'scripts/dsi/import.cjs'), stage, '--validar']);
  run('node', [path.join(backend, 'scripts/dsi/migrate-categories.cjs'), '--validar']);
  if (mode === '--validar') {
    console.log('Validación completa. Mongo no fue modificado. Para ejecutar la carga inicial: npm run recover -- --aplicar');
    return;
  }

  const backupDirectory = path.join(root, '.local/dsi/backups');
  await mkdir(backupDirectory, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = path.join(backupDirectory, `${databaseName}-${stamp}.archive.gz`);
  run('mongodump', [`--uri=${mongoUri}`, `--archive=${backupFile}`, '--gzip']);
  console.log('Respaldo creado:', path.relative(root, backupFile));

  const dbClient = await connect();
  try {
    const db = dbClient.db(databaseName);
    const removed = await clearImportedData(db);
    if (!await db.collection('businesses').countDocuments({})) {
      const now = new Date();
      await db.collection('businesses').insertOne({
        name: 'Milan',
        address: process.env.SHARED_BUSINESS_ADDRESS?.trim() || 'Direccion no configurada',
        taxRate: 21,
        createdAt: now,
        updatedAt: now,
      });
    }
    console.log('Datos previos limpiados (se conservan businesses y users):', JSON.stringify(removed));
  } finally {
    await dbClient.close();
  }

  for (const stage of stages) run('node', [path.join(backend, 'scripts/dsi/import.cjs'), stage, '--aplicar']);
  run('node', [path.join(backend, 'scripts/dsi/migrate-categories.cjs'), '--aplicar']);
  run('node', [path.join(backend, 'scripts/dsi/unify-collections.cjs')]);
  console.log('Recuperación terminada. Ejecutá las conciliaciones DSI antes de habilitar operaciones en el POS.');
}

main().catch(error => {
  console.error('Recover falló:', error.message);
  process.exitCode = 1;
});
