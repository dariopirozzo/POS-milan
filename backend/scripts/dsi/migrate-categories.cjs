const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { mongo: { MongoClient } } = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });
const mongoUri = process.env.MONGODB_URI;
if (!mongoUri) throw Error('Configurá MONGODB_URI en backend/.env o en el entorno.');
const databaseName = new URL(mongoUri).pathname.slice(1) || 'pos-milan';

// Run from any directory. Defaults to a preview; --aplicar writes to the configured Mongo database.
async function main() {
  const sql = "SET NOCOUNT ON; SELECT Id,Codigo,Descripcion,FechaBaja FROM TablasDetalle WHERE Tabla='RUBROS' FOR JSON PATH;\n";
  const output = execFileSync('sh', [path.join(__dirname, 'sql.sh')], { input: sql, encoding: 'utf8' });
  const categories = JSON.parse(output.trim());
  if (!categories.length || !categories.some(row => row.Descripcion.trim() === 'SIN RUBRO')) {
    throw Error('El catálogo de rubros cambió. Revisar antes de migrar.');
  }
  const client = await MongoClient.connect(mongoUri);
  try {
    const db = client.db(databaseName);
    if (process.argv.includes('--validar')) {
      if (!categories.length) throw Error('No se encontraron categorías DSI.');
      console.log(JSON.stringify({ categories: categories.length, mode: 'validado' }));
      return;
    }
    const businesses = await db.collection('businesses').find({}).toArray();
    if (businesses.length !== 1) throw Error('Se esperaba un único negocio');
    const businessId = businesses[0]._id;
    const known = await db.collection('categories').find({ businessId }).toArray();
    const names = new Set([...categories.map(row => row.Descripcion.trim()), ...known.map(row => row.name)]);
    const existing = await db.collection('products').distinct('category', { businessId });
    if (existing.some(name => !names.has((name ?? '').trim()))) {
      throw Error('Hay categorías ajenas a DSI que requieren asignación explícita');
    }
    console.log(JSON.stringify({ categories: categories.length, products: await db.collection('products').countDocuments({ businessId }), mode: process.argv.includes('--aplicar') ? 'aplicar' : 'preview' }));
    if (!process.argv.includes('--aplicar')) return;
    await db.collection('categories').createIndex({ businessId: 1, dsiId: 1 }, {
      name: 'category_dsi_source', unique: true, partialFilterExpression: { dsiId: { $type: 'number' } },
    });
    await db.collection('categories').bulkWrite(categories.map(row => ({
      updateOne: {
        filter: { businessId, dsiId: row.Id },
        update: { $setOnInsert: { businessId, dsiId: row.Id, code: row.Codigo, name: row.Descripcion.trim(), active: !row.FechaBaja, createdAt: new Date(), updatedAt: new Date() } },
        upsert: true,
      },
    })));
    for (const name of existing) {
      if (name !== name.trim()) await db.collection('products').updateMany({ businessId, category: name }, { $set: { category: name.trim() } });
    }
    console.log('Categorías cargadas y nombres de productos normalizados');
  } finally {
    await client.close();
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
