import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import mongoose, { Types } from 'mongoose';
import { Business } from '../src/models/Business';
import { Product } from '../src/models/Product';
import { SaleItem } from '../src/models/SaleItem';
import { StockMovement } from '../src/models/StockMovement';
import { salesService } from '../src/services/sales.service';

test('permite vender con stock insuficiente, sin bajar de cero ni inventar stock al anular', async (t) => {
  await mongoose.connect('mongodb://127.0.0.1:27028/?replicaSet=milanLocal', {
    dbName: `sales-stock-test-${randomUUID()}`, serverSelectionTimeoutMS: 3000,
  });
  t.after(async () => { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  const business = await Business.create({ name: 'Prueba', address: 'Prueba' });
  const businessId = String(business._id);
  const product = await Product.create({ businessId, name: 'Producto', price: 10, cost: 5, profitPercentage: 100, stock: 2 });
  const result = await salesService.createSale(businessId, String(new Types.ObjectId()), {
    paymentMethod: 'cash', items: [{ productId: String(product._id), quantity: 5 }],
  });
  assert.equal((await Product.findById(product._id))?.stock, 0);
  assert.equal((await SaleItem.findOne({ saleId: result.sale.id }))?.stockDeducted, 2);
  assert.equal((await StockMovement.findOne({ businessId, type: 'OUT' }))?.quantity, 2);
  await salesService.deleteSale(businessId, result.sale.id);
  assert.equal((await Product.findById(product._id))?.stock, 2);

  await Product.updateOne({ _id: product._id }, { $set: { stock: 0 } });
  const zero = await salesService.createSale(businessId, String(new Types.ObjectId()), {
    paymentMethod: 'cash', items: [{ productId: String(product._id), quantity: 3 }],
  });
  assert.equal((await Product.findById(product._id))?.stock, 0);
  await salesService.deleteSale(businessId, zero.sale.id);
  assert.equal((await Product.findById(product._id))?.stock, 0);
});
