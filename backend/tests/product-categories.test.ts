import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import mongoose, { Types } from 'mongoose';
import { Category } from '../src/models/Category';
import { ProductsService } from '../src/services/products.service';
import { createCategory, updateCategory } from '../src/services/categories.service';
import { Product } from '../src/models/Product';
import { app } from '../src/app';
import { generateToken } from '../src/utils/jwt';
import { AppError } from '../src/utils/appError';

test('categorías DSI: alta, edición, rechazo de defaults y aislamiento por negocio', async (t) => {
  process.env.JWT_SECRET = 'product-categories-test-secret';
  await mongoose.connect('mongodb://127.0.0.1:27028/?replicaSet=milanLocal', {
    dbName: `milan-categories-test-${randomUUID()}`, serverSelectionTimeoutMS: 3000,
  });
  t.after(async () => {
    await mongoose.connection.dropDatabase();
    mongoose.connection.removeAllListeners('disconnected');
    await mongoose.disconnect();
  });
  const businessId = String(new Types.ObjectId());
  await Category.create([
    { businessId, dsiId: 391, code: '000', name: 'SIN RUBRO', active: true },
    { businessId, dsiId: 393, code: '002', name: 'PERFUMERIA', active: true },
    { businessId, dsiId: 1454, code: '15', name: 'MAQUILLAJE', active: false },
  ]);
  await Category.init();
  const first = await createCategory(businessId, '  Cuidado   personal  ');
  const second = await createCategory(businessId, 'Hogar');
  assert.equal(first.name, 'Cuidado personal');
  assert.equal(first.dsiId, undefined);
  assert.equal(second.dsiId, undefined);
  await assert.rejects(createCategory(businessId, 'cuidado personal'), (error: unknown) => error instanceof AppError && error.statusCode === 409);
  await createCategory(String(new Types.ObjectId()), 'Cuidado personal');
  const service = new ProductsService();
  const input = { name: 'Producto de prueba', cost: 1, price: 2, stock: 0, minimumStock: 0 };
  const product = await service.createProduct(businessId, { ...input, category: ' PERFUMERIA ' });
  assert.equal(product.category, 'PERFUMERIA');
  const updated = await service.updateProduct(businessId, String(product._id), { category: 'SIN RUBRO' });
  assert.equal(updated.category, 'SIN RUBRO');
  const nativeProduct = await service.createProduct(businessId, { ...input, category: first.name });
  await updateCategory(businessId, String(first._id), { name: 'Cuidado de la piel' });
  assert.equal((await Product.findById(nativeProduct._id))?.category, 'Cuidado de la piel');
  await updateCategory(businessId, String(first._id), { active: false });
  await assert.rejects(service.createProduct(businessId, { ...input, category: 'Cuidado de la piel' }), (error: unknown) => error instanceof AppError && error.statusCode === 400);
  const preserved = await service.updateProduct(businessId, String(nativeProduct._id), { name: 'Editado', category: 'Cuidado de la piel' });
  assert.equal(preserved.name, 'Editado');
  await assert.rejects(updateCategory(String(new Types.ObjectId()), String(first._id), { name: 'Ajena' }), (error: unknown) => error instanceof AppError && error.statusCode === 404);
  await assert.rejects(updateCategory(businessId, String(first._id), { name: 'Hogar' }), (error: unknown) => error instanceof AppError && error.statusCode === 409);
  assert.equal((await Product.findById(nativeProduct._id))?.category, 'Cuidado de la piel');
  await updateCategory(businessId, String(first._id), { active: true });
  await service.createProduct(businessId, { ...input, category: 'Cuidado de la piel' });
  for (const category of ['general', 'beverages', 'snacks', 'cleaning', 'services', 'MAQUILLAJE']) {
    await assert.rejects(service.createProduct(businessId, { ...input, category }), (error: unknown) => error instanceof AppError && error.statusCode === 400);
  }
  await assert.rejects(service.createProduct(String(new Types.ObjectId()), { ...input, category: 'PERFUMERIA' }), (error: unknown) => error instanceof AppError && error.statusCode === 400);
  const oldName = 'Cuidado de la piel';
  const results = await Promise.allSettled([
    updateCategory(businessId, String(first._id), { name: 'Dermocosmética' }),
    service.createProduct(businessId, { ...input, category: oldName }),
  ]);
  assert.equal(results[0].status, 'fulfilled');
  assert.equal(await Product.countDocuments({ businessId, category: oldName }), 0);

  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw Error('Servidor no disponible');
    const token = generateToken({ businessId, userId: String(new Types.ObjectId()), role: 'admin', email: 'test@example.test' });
    const request = (path: string, method: string, body?: unknown) => fetch(`http://127.0.0.1:${address.port}/products/categories${path}`, {
      method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const createdResponse = await request('', 'POST', { name: 'Categoría por API' });
    assert.equal(createdResponse.status, 201);
    const created = await createdResponse.json();
    assert.equal(created.dsiId, undefined);
    assert.equal((await request('', 'POST', { name: 'categoría por api' })).status, 409);
    assert.equal((await request('', 'POST', { name: '   ' })).status, 400);
    assert.equal((await request('/invalido', 'PUT', { active: false })).status, 400);
    const edited = await request('/' + created._id, 'PUT', { name: 'Nuevo nombre', active: false });
    assert.equal(edited.status, 200);
    assert.equal((await edited.json()).active, false);
    const listResponse = await request('', 'GET');
    assert.equal(listResponse.status, 200);
    const list = await listResponse.json();
    assert.ok(list.some((row: { name: string }) => row.name === 'Nuevo nombre'));
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }

});
