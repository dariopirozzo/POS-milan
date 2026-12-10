const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { MongoClient, BSON: { EJSON } } = require('mongodb');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

async function main() {
  const [directory, ...requested] = process.argv.slice(2);
  if (!directory) throw Error('Falta el directorio del corte');
  const plan = EJSON.parse(readFileSync(path.join(directory, 'lotes/manifest.json'), 'utf8'));
  const uri = process.env.MONGODB_URI;
  const target = new URL(uri);
  const port = execFileSync('docker', ['port', 'milan-nivelacion-ensayo', '27017/tcp'], { encoding: 'utf8' }).trim();
  if (target.hostname !== 'cluster0.f24h1wv.mongodb.net' || target.pathname !== '/pos-milan' ||
      !/^127\.0\.0\.1:\d+$/.test(port)) throw Error('Origen o destino inesperado');
  const cloud = new MongoClient(uri, { serverSelectionTimeoutMS: 12000, compressors: ['zlib'] });
  const local = new MongoClient('mongodb://' + port, { serverSelectionTimeoutMS: 5000 });
  const entries = Object.entries(plan.collections).filter(([name, lot]) => lot.file && (!requested.length || requested.includes(name)));
  if (requested.length && entries.length !== requested.length) throw Error('Lote desconocido');
  try {
    const dest = cloud.db('pos-milan');
    const input = local.db('milan_nivelacion_ensayo');
    async function upload([name, lot]) {
      const tempName = 'nivelacion_20261204__' + name;
      const exists = await dest.listCollections({ name: tempName }).hasNext();
      if (!exists) await dest.createCollection(tempName);
      const collection = dest.collection(tempName);
      const current = await collection.estimatedDocumentCount();
      if (current > lot.count) throw Error('La copia temporal contiene documentos inesperados: ' + name);
      if (current < lot.count) {
        const completed = new Set();
        if (current) {
          for await (const document of collection.find({}, { projection: { _id: 1 }, batchSize: 10000 })) {
            completed.add(String(document._id));
          }
        }
        let inserted = completed.size;
        let batch = [];
        async function flush() {
          if (batch.length) {
            await collection.insertMany(batch, { ordered: true });
            inserted += batch.length;
            if (inserted % 10000 < batch.length || inserted === lot.count) console.log(name, inserted, '/', lot.count);
          }
          batch = [];
        }
        for await (const document of input.collection(name).find({}, { batchSize: 2000 })) {
          if (completed.has(String(document._id))) continue;
          batch.push(document);
          if (batch.length === 1000) await flush();
        }
        await flush();
      }
      if (lot.indexes.length) await collection.createIndexes(lot.indexes);
      if (await collection.estimatedDocumentCount() !== lot.count) throw Error('Conteo temporal distinto: ' + name);
      console.log('Lote verificado', name, lot.count);
    }
    // Cargar primero los lotes aún no materializados, con concurrencia acotada.
    for (let i = 0; i < entries.length; i += 3) {
      const outcomes = await Promise.allSettled(entries.slice(i, i + 3).map(upload));
      const failed = outcomes.find(outcome => outcome.status === 'rejected');
      if (failed) throw failed.reason;
    }
  } finally {
    await Promise.all([local.close(), cloud.close()]);
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
