import assert from 'node:assert/strict';
import mongoose, { ClientSession } from 'mongoose';
import test from 'node:test';
import { ProductsService } from '../src/services/products.service';
import { productRepository } from '../src/repositories/product.repository';
import { Business } from '../src/models/Business';
import { Category } from '../src/models/Category';
import { Product } from '../src/models/Product';
import { AppError } from '../src/utils/appError';

const input = { name: 'Producto', barcode: '111', alternateBarcodes: ['222', '333'], cost: 1, price: 2, stock: 1, minimumStock: 0 };

test('EAN: normaliza, valida conflictos y excluye el producto editado', async (t) => {
  const service = new ProductsService();
  const session = {} as ClientSession;
  t.mock.method(Business, 'updateOne', async () => ({ matchedCount: 1 }));
  t.mock.method(mongoose.connection, 'transaction', async (callback: (session: ClientSession) => Promise<unknown>) => callback(session));
  t.mock.method(Category, 'findOneAndUpdate', async () => ({ name: 'SIN RUBRO' }));
  const find = t.mock.method(productRepository, 'findByAnyBarcode', async () => null);
  const create = t.mock.method(productRepository, 'create', async (data: unknown) => data);
  await service.createProduct('business', { ...input, barcode: ' 1 11 ', alternateBarcodes: [' 222 ', '2 22', '111', '333'] });
  assert.deepEqual(find.mock.calls[0].arguments, ['business', ['222', '333', '111'], undefined, session]);
  assert.deepEqual(create.mock.calls[0].arguments[0], {
    businessId: 'business',
    ...input,
    profitPercentage: 100,
    vatTreatment: 21,
    category: 'SIN RUBRO',
  });

  find.mock.mockImplementation(async () => new Product({ name: 'Otro producto', barcode: '333' }));
  await assert.rejects(service.createProduct('business', input), (error: unknown) => {
    assert.ok(error instanceof AppError);
    assert.equal(error.statusCode, 409);
    assert.match(error.message, /333.*Otro producto/);
    return true;
  });
  assert.equal(create.mock.callCount(), 1);

  find.mock.mockImplementation(async () => null);
  t.mock.method(productRepository, 'findByIdAndBusiness', async () => input);
  const update = t.mock.method(productRepository, 'updateByIdAndBusiness', async (_id: string, _business: string, data: unknown) => data);
  await service.updateProduct('business', 'product', { alternateBarcodes: ['222', '111'] });
  assert.deepEqual(find.mock.calls.at(-1)?.arguments, ['business', ['222', '111'], 'product', session]);
  assert.deepEqual(update.mock.calls[0].arguments[2], { barcode: '111', alternateBarcodes: ['222'] });
  const calls = find.mock.callCount();
  await service.updateProduct('business', 'product', { price: 5 });
  assert.equal(find.mock.callCount(), calls);
  t.mock.restoreAll();
});
