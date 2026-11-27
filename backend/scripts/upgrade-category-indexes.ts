import 'dotenv/config';
import mongoose from 'mongoose';

async function main() {
  if (!process.env.MONGODB_URI) throw new Error('Falta MONGODB_URI');
  await mongoose.connect(process.env.MONGODB_URI);
  try {
    const collection = mongoose.connection.collection('categories');
    await collection.createIndex({ businessId: 1, name: 1 }, {
      unique: true, collation: { locale: 'es', strength: 2 },
    });
    await collection.createIndex({ businessId: 1, dsiId: 1 }, {
      name: 'category_dsi_source', unique: true,
      partialFilterExpression: { dsiId: { $type: 'number' } },
    });
    const oldIndex = (await collection.indexes()).find(index => index.name === 'businessId_1_dsiId_1');
    if (oldIndex) await collection.dropIndex('businessId_1_dsiId_1');
    console.log('Índices de categorías actualizados');
  } finally {
    await mongoose.disconnect();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
