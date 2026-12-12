import assert from 'node:assert/strict';
import { LoginSession } from '../src/models/LoginSession';
import { User } from '../src/models/User';
import test from 'node:test';
import express from 'express';
import { productsRoutes } from '../src/routes/products.routes';
import { productsService } from '../src/services/products.service';
import { errorHandler } from '../src/middlewares/error.middleware';
import { generateToken } from '../src/utils/jwt';

test('crear y editar productos conserva más de 20 EAN alternativos', async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'barcode-route-regression-test';
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });
  t.mock.method(LoginSession, 'findOne', () => ({ select: () => ({ lean: async () => ({ accessVersion: 0 }) }) }));
  t.mock.method(User, 'findOne', () => ({ select: () => ({ lean: async () => ({ role: 'admin' }) }) }));
  const codes = Array.from({ length: 52 }, (_, index) => String(7798184680000 + index));
  const create = t.mock.method(productsService, 'createProduct', async (_business: string, input: unknown) => input);
  const update = t.mock.method(productsService, 'updateProduct', async (_business: string, _id: string, input: unknown) => input);
  const app = express();
  app.use(express.json());
  app.use('/products', productsRoutes);
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const token = generateToken({ sid: 'test', userId: 'user', businessId: 'business', role: 'admin', email: 'test@example.com' });
  const payload = { name: 'Saphirus', barcode: '10425', alternateBarcodes: codes, price: 10, cost: 5, stock: 909, minimumStock: 0 };
  for (const [method, path, status] of [
    ['POST', '/products', 201],
    ['PUT', '/products/a3ce67585c9278bf1e763ebd', 200],
  ] as const) {
    const response = await fetch(`http://127.0.0.1:${address.port}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const body = await response.json();
    assert.equal(response.status, status, JSON.stringify(body));
    assert.deepEqual(body.alternateBarcodes, codes);
  }
  assert.equal(create.mock.callCount(), 1);
  assert.equal(update.mock.callCount(), 1);
});
