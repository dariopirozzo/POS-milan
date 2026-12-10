const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { createReadStream } = require('node:fs');
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { MongoClient, BSON: { EJSON } } = require('mongodb');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
process.umask(0o077);

async function main() {
  const [workspace, mode, ...rest] = process.argv.slice(2);
  if (!workspace || (mode && mode !== '--antes-de-liberar') || rest.length) throw Error('Se esperaba el directorio del corte');
  const beforeRelease = mode === '--antes-de-liberar';
  const directory = path.resolve(workspace);
  const plan = EJSON.parse(await readFile(path.join(directory, 'lotes/manifest.json'), 'utf8'));
  const uri = process.env.MONGODB_URI;
  const target = new URL(uri);
  if (target.protocol !== 'mongodb+srv:' || target.hostname !== 'cluster0.f24h1wv.mongodb.net' ||
      target.pathname !== '/pos-milan' || plan.destination !== 'pos-milan') throw Error('Destino inesperado');
  let expectedCounts;
  if (beforeRelease) {
    const atlas = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
    try {
      const db = atlas.db('pos-milan');
      expectedCounts = Object.fromEntries(await Promise.all(Object.keys(plan.collections).map(async name =>
        [name, await db.collection(name).estimatedDocumentCount()])));
    } finally {
      await atlas.close();
    }
  } else {
    expectedCounts = EJSON.parse(await readFile(path.join(directory, 'corte-atlas.json'), 'utf8')).oldCounts;
  }

  const backup = path.join(directory, 'atlas-corte-anterior.archive.gz');
  const backupPrefix = beforeRelease ? '' : 'nivelacion_anterior_20261204__';
  const configuration = await mkdtemp(path.join(directory, 'tools-'));
  const file = path.join(configuration, 'atlas.yml');
  try {
    await writeFile(file, JSON.stringify({ uri }), { mode: 0o600 });
    const exclude = beforeRelease ? [] : Object.keys(plan.collections).map(name => '--excludeCollection=' + name);
    execFileSync('mongodump', ['--config=' + file, '--db=pos-milan', '--archive=' + backup, '--gzip',
      '--quiet', '--excludeCollectionsWithPrefix=nivelacion_20261204__', ...exclude], { stdio: 'inherit' });
  } finally {
    await rm(configuration, { recursive: true, force: true });
  }

  const host = execFileSync('docker', ['port', 'milan-nivelacion-ensayo', '27017/tcp'], { encoding: 'utf8' }).trim();
  if (!/^127\.0\.0\.1:\d+$/.test(host)) throw Error('Destino de verificación no disponible');
  const test = 'milan_atlas_corte_verificacion';
  execFileSync('mongorestore', ['--host=' + host, '--archive=' + backup, '--gzip',
    '--nsInclude=pos-milan.' + backupPrefix + '*', '--nsFrom=pos-milan.' + backupPrefix + '*', '--nsTo=' + test + '.*',
    '--stopOnError', '--quiet'], { stdio: 'inherit' });
  const client = new MongoClient('mongodb://' + host, { serverSelectionTimeoutMS: 5000 });
  try {
    const db = client.db(test);
    const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map(({ name }) => name);
    const expected = Object.keys(expectedCounts);
    if (expected.length !== names.length || names.some(name => !Object.hasOwn(expectedCounts, name))) throw Error('El respaldo no contiene el inventario del corte');
    const counts = Object.fromEntries(await Promise.all(expected.map(async name => [name, await db.collection(name).countDocuments()])));
    if (expected.some(name => counts[name] !== expectedCounts[name])) throw Error('El respaldo restaurado no concilia con los conteos anteriores al corte');
    const digest = createHash('sha256');
    for await (const buffer of createReadStream(backup)) digest.update(buffer);
    await writeFile(path.join(directory, 'atlas-reversion-verificada.json'),
      JSON.stringify({ counts, sha256: digest.digest('hex'), archive: path.basename(backup), beforeRelease }, null, 2) + '\n', { mode: 0o600 });
    console.log('Restauración exacta comprobada:', expected.length, 'colecciones previas');
  } finally {
    await client.close();
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
