const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const { createRequire } = require('node:module');
const backendRequire = createRequire(path.resolve(__dirname, '../backend/package.json'));
const { MongoClient } = backendRequire('mongoose').mongo;

const root = path.resolve(__dirname, '..');
const dataPath = path.join(root, '.local', 'mongodb');
const logPath = path.join(root, '.local', 'mongodb.log');
const uri = 'mongodb://127.0.0.1:27028/?directConnection=true';
const replicaSet = 'milanLocal';
const host = '127.0.0.1:27028';

async function main() {
  fs.mkdirSync(dataPath, { recursive: true });
  let client = new MongoClient(uri, { serverSelectionTimeoutMS: 2000 });
  try {
    await client.connect();
  } catch {
    await client.close();
    const result = spawnSync('mongod', [
      '--dbpath', dataPath, '--port', '27028', '--bind_ip', '127.0.0.1',
      '--replSet', replicaSet, '--logpath', logPath, '--logappend', '--fork',
    ], { encoding: 'utf8' });
    if (result.error || result.status !== 0) {
      throw new Error(`No se pudo iniciar MongoDB local. ${result.error?.message || result.stdout || result.stderr} Revisá ${logPath}`);
    }
    client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
    await client.connect();
  }

  try {
    const admin = client.db('admin');
    const { parsed } = await admin.command({ getCmdLineOpts: 1 });
    if (parsed?.storage?.dbPath !== dataPath || parsed?.replication?.replSet !== replicaSet) {
      throw new Error('El puerto 27028 pertenece a otra instancia de MongoDB.');
    }
    const hello = await admin.command({ hello: 1 });
    if (hello.setName && hello.setName !== replicaSet) {
      throw new Error('El puerto 27028 pertenece a otra instancia de MongoDB. No se modificó.');
    }
    if (!hello.setName) {
      // An uninitialized replica set reports isreplicaset; a standalone does not.
      if (!hello.isreplicaset) throw new Error('El puerto 27028 está ocupado por un MongoDB sin replica set. No se modificó.');
      await admin.command({ replSetInitiate: {
        _id: replicaSet, members: [{ _id: 0, host }],
      } });
    }
    let ready = false;
    for (let attempt = 0; attempt < 60; attempt++) {
      if ((await admin.command({ hello: 1 })).isWritablePrimary) { ready = true; break; }
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    if (!ready) throw new Error('MongoDB local no eligió un primario. Revisá ' + logPath);
    console.log('MongoDB local listo en 127.0.0.1:27028 (replica set milanLocal)');
  } finally {
    await client.close();
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
