import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import mongoose, { Types } from 'mongoose';
import { Category } from '../src/models/Category';
import { Product } from '../src/models/Product';
import { Supplier } from '../src/models/Supplier';
import { ProductsService } from '../src/services/products.service';
import { AppError } from '../src/utils/appError';

test('proveedor opcional: asociación por ID, aislamiento, inactivos y desvinculación', async (t) => {
  await mongoose.connect('mongodb://127.0.0.1:27028/?replicaSet=milanLocal', {
    dbName: `milan-suppliers-test-${randomUUID()}`,
    serverSelectionTimeoutMS: 3000,
  });
  t.after(async () => {
    try {
      await mongoose.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  });
  await Promise.all([Category.init(), Product.init(), Supplier.init()]);
  const businessId = String(new Types.ObjectId());
  const supplier = await Supplier.create({
    businessId,
    name: 'Proveedor elegido',
  });
  const foreign = await Supplier.create({
    businessId: new Types.ObjectId(),
    name: 'Otro negocio',
  });
  await Category.create({ businessId, name: 'SIN RUBRO', active: true });
  const service = new ProductsService();
  const input = {
    name: 'Producto',
    category: 'SIN RUBRO',
    cost: 1,
    price: 2,
    stock: 0,
    minimumStock: 0,
  };

  const optional = await service.createProduct(businessId, input);
  assert.equal(optional.supplierId, undefined);
  const product = await service.createProduct(businessId, {
    ...input,
    supplierId: String(supplier._id),
    supplier: 'Nombre manipulado',
  });
  assert.equal(String(product.supplierId), String(supplier._id));
  assert.equal(product.supplier, 'Proveedor elegido');
  const saved = await Product.findById(product._id);
  assert.equal(String(saved?.supplierId), String(supplier._id));

  await assert.rejects(
    service.createProduct(businessId, {
      ...input,
      supplierId: String(foreign._id),
    }),
    (error: unknown) => error instanceof AppError && error.statusCode === 400,
  );
  supplier.inactive = true;
  await supplier.save();
  await assert.rejects(
    service.createProduct(businessId, {
      ...input,
      supplierId: String(supplier._id),
    }),
    (error: unknown) => error instanceof AppError && error.statusCode === 400,
  );
  const preserved = await service.updateProduct(
    businessId,
    String(product._id),
    {
      supplierId: String(supplier._id),
      price: 3,
    },
  );
  assert.equal(String(preserved.supplierId), String(supplier._id));
  const cleared = await service.updateProduct(businessId, String(product._id), {
    supplierId: null,
  });
  assert.equal(cleared.supplierId, null);
  assert.equal(cleared.supplier, '');
  const withoutSupplier = await service.createProduct(businessId, {
    ...input,
    supplierId: null,
  });
  assert.equal(withoutSupplier.supplierId, null);
  assert.equal(withoutSupplier.supplier, '');

  const legacy = await Product.create({
    ...input,
    businessId,
    supplier: 'Nombre histórico',
  });
  const updatedLegacy = await service.updateProduct(
    businessId,
    String(legacy._id),
    { category: 'SIN RUBRO', price: 4 },
  );
  assert.equal(updatedLegacy.supplier, 'Nombre histórico');
});
