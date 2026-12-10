import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import express from 'express';
import mongoose, { Types } from 'mongoose';
import { productsRoutes } from '../src/routes/products.routes';
import { errorHandler } from '../src/middlewares/error.middleware';
import { generateToken } from '../src/utils/jwt';

test('paginación y búsqueda de productos mantienen filtros y aislamiento', async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'product-pagination-test';
  await mongoose.connect('mongodb://127.0.0.1:27028/?replicaSet=milanLocal', {
    dbName: `milan-product-page-test-${randomUUID()}`, serverSelectionTimeoutMS: 3000,
  });
  t.after(async () => {
    await mongoose.connection.dropDatabase();
    mongoose.connection.removeAllListeners('disconnected');
    await mongoose.disconnect();
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });

  const businessId = new Types.ObjectId();
  const otherBusiness = new Types.ObjectId();
  const collection = mongoose.connection.db!.collection('products');
  await collection.insertMany([
    ...Array.from({ length: 30 }, (_, index) => ({
      businessId, name: `Producto ${index}`, category: 'GENERAL',
      createdAt: new Date(2024, 0, index + 1),
    })),
    { businessId, name: 'Café crema', supplier: 'Saphirus', category: ' PERFUMERIA ', barcode: '10.25', alternateBarcodes: ['abc 999'], createdAt: new Date(2025, 0, 1) },
    { businessId, name: 'Crema', supplier: 'Otro', createdAt: new Date(2025, 0, 2) },
    { businessId, name: 'Cafe\u0301 molido', supplier: 'Saphirus', category: 'ALIMENTOS', createdAt: new Date(2025, 0, 3) },
    { businessId: otherBusiness, name: 'Café crema', supplier: 'Saphirus', category: 'PERFUMERIA', createdAt: new Date(2025, 0, 4) },
  ]);
  const app = express();
  app.use(express.json());
  app.use('/products', productsRoutes);
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const token = generateToken({ businessId: String(businessId), userId: String(new Types.ObjectId()), role: 'admin', email: 'test@example.test' });
  async function get(query: string) {
    const response = await fetch(`http://127.0.0.1:${address.port}/products?${query}`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(response.status, 200);
    return response.json();
  }

  const first = await get('page=1&limit=25');
  const second = await get('page=2&limit=25');
  assert.equal(first.total, 33);
  assert.equal(first.totalPages, 2);
  assert.equal(first.items.length, 25);
  assert.equal(second.items.length, 8);
  assert.equal(new Set([...first.items, ...second.items].map((item: { _id: string }) => item._id)).size, 33);

  const search = await get('search=saphirus%20cafe');
  assert.equal(search.total, 2);
  const category = await get('search=saphirus%20cafe&category=PERFUMERIA');
  assert.equal(category.total, 1);
  assert.equal(category.items[0].name, 'Café crema');
  assert.equal((await get('search=sin%20rubro')).total, 1);
  assert.equal((await get('category=SIN%20RUBRO')).total, 1);
  assert.equal((await get('barcode=abc999')).items[0].name, 'Café crema');
  assert.equal((await get('search=10.25')).total, 1);
  assert.equal((await get('search=10x25')).total, 0);
});
