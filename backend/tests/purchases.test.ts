import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import mongoose, { Types } from 'mongoose';
import { app } from '../src/app';
import { Product } from '../src/models/Product';
import { Purchase } from '../src/models/Purchase';
import { PurchaseItem } from '../src/models/PurchaseItem';
import { PaymentOrder } from '../src/models/PaymentOrder';
import { StockMovement } from '../src/models/StockMovement';
import { Supplier } from '../src/models/Supplier';
import { generateToken } from '../src/utils/jwt';

test('proveedores y compras están aislados y una compra actualiza el catálogo', async (t) => {
  const database = `milan-purchases-test-${randomUUID()}`;
  await mongoose.connect('mongodb://127.0.0.1:27028/?replicaSet=milanLocal', { dbName: database, serverSelectionTimeoutMS: 3000 });
  const server = app.listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await mongoose.connection.dropDatabase();
    mongoose.connection.removeAllListeners('disconnected');
    await mongoose.disconnect();
  });
  await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('Servidor de prueba no disponible');
  process.env.JWT_SECRET = 'purchases-test-secret';
  const businessId = new Types.ObjectId();
  const otherBusiness = new Types.ObjectId();
  const token = generateToken({ businessId: String(businessId), userId: String(new Types.ObjectId()), role: 'admin', email: 'test@example.test' });
  const request = async (path: string, method = 'GET', body?: unknown) => {
    const response = await fetch(`http://127.0.0.1:${address.port}${path}`, {
      method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() };
  };
  const supplier = await Supplier.create({ businessId, name: 'Proveedor', inactive: false });
  const other = await Supplier.create({ businessId: otherBusiness, name: 'Otro' });
  const product = await Product.create({ businessId, name: 'Detergente suelto', barcode: '02202', cost: 5, price: 10, profitPercentage: 100, stock: 7 });

  const listed = await request('/suppliers');
  assert.equal(listed.status, 200);
  assert.equal(listed.body.length, 1);
  assert.equal((await request(`/suppliers/${other.id}`, 'PUT', { name: 'Cambio' })).status, 404);
  assert.equal((await request(`/suppliers/${supplier.id}`, 'PUT', { name: 'Proveedor editado', businessId: String(otherBusiness), dsiId: 99 })).status, 200);
  const updated = await Supplier.findById(supplier._id);
  assert.equal(String(updated?.businessId), String(businessId));
  assert.equal(updated?.dsiId, undefined);

  const payload = { supplierId: supplier.id, invoiceNumber: '0001-00001234', notes: 'Entregar por depósito', items: [{ productId: product.id, quantity: 3, cost: 8, profitPercentage: 30 }] };
  const created = await request('/purchases', 'POST', payload);
  assert.equal(created.status, 201);
  assert.equal(created.body.purchase.total, 24);
  assert.equal(created.body.purchase.invoiceNumber, '0001-00001234');
  assert.equal(created.body.purchase.purchaseNumber, undefined);
  assert.equal((await request('/purchases', 'POST', { ...payload, invoiceNumber: '' })).status, 400);
  assert.equal(created.body.purchase.notes, 'Entregar por depósito');
  assert.equal(created.body.itemDetails[0].barcode, '02202');
  assert.equal(created.body.itemDetails[0].name, 'Detergente suelto');
  const currentProduct = await Product.findById(product._id);
  assert.equal(currentProduct?.stock, 10);
  assert.equal(currentProduct?.cost, 8);
  assert.equal(currentProduct?.profitPercentage, 30);
  assert.equal(currentProduct?.price, 10.4);
  assert.equal(await StockMovement.countDocuments({ businessId, productId: product._id, type: 'IN', reason: 'PURCHASE', quantity: 3 }), 1);
  const purchases = await request('/purchases?source=local&page=1');
  assert.equal(purchases.status, 200);
  assert.equal(purchases.body.total, 1);
  assert.equal((await request(`/purchases/${created.body.purchase._id}?source=local`)).body.items.length, 1);
  await Supplier.updateOne({ _id: supplier._id }, { inactive: true });
  assert.equal((await request('/purchases', 'POST', payload)).status, 404);
  assert.equal((await request('/purchases', 'POST', { ...payload, supplierId: other.id })).status, 404);
  assert.equal(await Purchase.countDocuments(), 1);

  await mongoose.connection.db!.collection('dsi_proveedores').insertMany([
    { businessId, Id: 25, Nombre: 'Proveedor histórico' },
    { businessId: otherBusiness, Id: 25, Nombre: 'Otro comercio' },
  ]);
  await mongoose.connection.db!.collection('dsi_productos').insertMany([
    { businessId, CodArticulo: '02202', Descripcion: 'Detergente suelto' },
    { businessId: otherBusiness, CodArticulo: '02202', Descripcion: 'Otro producto' },
  ]);
  await mongoose.connection.db!.collection('dsi_compras').insertMany([
    { businessId, IdMovimiento: 10, IdEntidad: 25, Fecha: '2026-01-10', Numero: '001', Tipo: 'F', ImpTotal: 24, detalle: [
      { Renglon: 1, CodArticulo: '02202', Cantidad: 3 },
      { Renglon: 2, CodArticulo: '02202', Descripcion: 'Nombre del comprobante', Cantidad: 1 },
      { Renglon: 3, CodArticulo: 'desconocido', Cantidad: 1 },
    ] },
    { businessId: otherBusiness, IdMovimiento: 11, IdEntidad: 25, Fecha: '2026-01-11', ImpTotal: 100 },
  ]);
  const history = await request('/purchases?source=dsi&page=1');
  assert.equal(history.body.total, 1);
  assert.equal(history.body.items[0].supplier, 'Proveedor histórico');
  const detail = (await request('/purchases/10?source=dsi')).body.detalle;
  assert.equal(detail[0].Cantidad, 3);
  assert.equal(detail[0].Descripcion, 'Detergente suelto');
  assert.equal(detail[1].Descripcion, 'Nombre del comprobante');
  assert.equal(detail[2].Descripcion, undefined);
  assert.equal((await request('/purchases/11?source=dsi')).status, 404);

  await Supplier.updateOne({ _id: supplier._id }, { dsiId: 25 });
  await Purchase.collection.updateOne({ _id: new Types.ObjectId(created.body.purchase._id) }, { $set: { createdAt: new Date('2026-01-10T18:00:00Z') } });
  await mongoose.connection.db!.collection('dsi_compras').insertMany(
    Array.from({ length: 25 }, (_, index) => ({
      businessId, IdMovimiento: 100 + index, IdEntidad: 25, Tipo: 'F', Fecha: '2026-01-11', ImpTotal: 1,
    })),
  );
  const firstPage = await request('/purchases?page=1');
  const secondPage = await request('/purchases?page=2');
  assert.equal(firstPage.status, 200);
  assert.equal(firstPage.body.total, 27);
  assert.equal(firstPage.body.items.length, 25);
  assert.ok(firstPage.body.items.every((item: { source: string }) => item.source === 'dsi'));
  assert.equal(firstPage.body.items[0].supplier, 'Proveedor editado');
  assert.deepEqual(secondPage.body.items.map((item: { source: string }) => item.source), ['local', 'dsi']);
  assert.equal(secondPage.body.items[1].id, '10');

  const purchaseId = created.body.purchase._id;
  const generated = await request(`/purchases/${purchaseId}/payment-order?source=local`, 'POST', {});
  assert.equal(generated.status, 200);
  assert.equal(generated.body.amount, 24);
  assert.equal(generated.body.number, '000000000494');
  assert.equal(generated.body.purchaseNumber, '0001-00001234');
  const afterOrder = await request('/purchases?page=2');
  assert.equal(afterOrder.body.items.find((item: { id: string }) => item.id === purchaseId).hasPaymentOrder, true);
  assert.equal(generated.body.supplier, 'Proveedor editado');
  assert.equal(generated.body.historical, false);
  const repeated = await request(`/purchases/${purchaseId}/payment-order?source=local`, 'POST', {});
  assert.equal(repeated.body.id, generated.body.id);
  assert.equal(await PaymentOrder.countDocuments({ businessId }), 1);
  const supplierPurchases = await request(`/suppliers/${supplier.id}/purchases`);
  const supplierInvoice = supplierPurchases.body.items.find((item: { id: string }) => item.id === purchaseId);
  assert.deepEqual(supplierInvoice.paymentOrders, [generated.body]);
  assert.ok(!supplierPurchases.body.items.some((item: { id: string }) => item.id === generated.body.id));
  const localDetail = await request(`/purchases/${purchaseId}?source=local`);
  assert.equal(localDetail.body.paymentOrders[0].id, generated.body.id);
  const foreignPurchase = await Purchase.create({ businessId: otherBusiness, supplier: 'Otro', total: 10 });
  assert.equal((await request(`/purchases/${foreignPurchase.id}/payment-order?source=local`, 'POST', {})).status, 404);

  await mongoose.connection.db!.collection('dsi_compras').insertOne({
    businessId, IdMovimiento: 12, IdEntidad: 25, Tipo: 'P', Numero: 'OP-1', Fecha: '2026-01-12', ImpTotal: 24,
  });
  await mongoose.connection.db!.collection('dsi_compras').updateOne(
    { businessId, IdMovimiento: 10 },
    { $set: { imputaciones: [{ Tipo: 'P', IdImputacion: 12, Importe: 24 }] } },
  );
  const historicalOrder = await request('/purchases/10/payment-order?source=dsi', 'POST', {});
  assert.equal(historicalOrder.status, 200);
  assert.equal(historicalOrder.body.historical, true);
  assert.equal(historicalOrder.body.number, 'OP-1');
  const supplierHistorical = await request(`/suppliers/${supplier.id}/purchases`);
  assert.deepEqual(supplierHistorical.body.items.find((item: { id: string }) => item.id === '10').paymentOrders, [historicalOrder.body]);
  assert.ok(!supplierHistorical.body.items.some((item: { id: string }) => item.id === '12'));
  const historicalList = await request('/purchases?page=2');
  assert.equal(historicalList.body.items.find((item: { id: string }) => item.id === '10').hasPaymentOrder, true);
  assert.equal(historicalList.body.total, 27);
  assert.equal((await request('/purchases/10?source=dsi')).body.paymentOrders[0].id, 'dsi-12');
  assert.equal(await PaymentOrder.countDocuments({ businessId }), 1);
  assert.equal((await request('/purchases/12/payment-order?source=dsi', 'POST', {})).status, 400);
  await mongoose.connection.db!.collection('dsi_compras').updateOne(
    { businessId, IdMovimiento: 10 }, { $set: { imputaciones: [{ Tipo: 'P', IdImputacion: 999, Importe: 24 }] } },
  );
  assert.equal((await request('/purchases/10/payment-order?source=dsi', 'POST', {})).status, 409);
  await mongoose.connection.db!.collection('dsi_compras').updateOne(
    { businessId, IdMovimiento: 10 }, { $set: { imputaciones: [] } },
  );
  const dsiOrder = await request('/purchases/10/payment-order?source=dsi', 'POST', {});
  assert.equal(dsiOrder.status, 200);
  assert.equal(dsiOrder.body.historical, false);
  const supplierHistory = await request(`/suppliers/${supplier.id}/purchases`);
  assert.deepEqual(supplierHistory.body.items.find((item: { id: string }) => item.id === '10').paymentOrders, [dsiOrder.body]);
  assert.ok(!supplierHistory.body.items.some((item: { id: string }) => item.id === dsiOrder.body.id));
  assert.equal((await request('/purchases/10?source=dsi')).body.paymentOrders[0].id, dsiOrder.body.id);
  const unchangedHistory = await mongoose.connection.db!.collection('dsi_compras').findOne({ businessId, IdMovimiento: 10 });
  assert.deepEqual(unchangedHistory?.imputaciones, []);
  assert.equal(unchangedHistory?.pagos, undefined);
  assert.equal((await request('/purchases/11/payment-order?source=dsi', 'POST', {})).status, 404);
  await mongoose.connection.db!.collection('dsi_compras').insertMany([
    { businessId, IdMovimiento: 13, IdEntidad: 25, Tipo: 'F', Fecha: '2026-01-13', ImpTotal: 50 },
    { businessId, IdMovimiento: 14, IdEntidad: 25, Tipo: 'F', Fecha: '2026-01-14', FechaBaja: '2026-01-15', ImpTotal: 50 },
  ]);
  const simultaneous = await Promise.all([
    request('/purchases/13/payment-order?source=dsi', 'POST', {}),
    request('/purchases/13/payment-order?source=dsi', 'POST', {}),
  ]);
  assert.ok(simultaneous.every(result => result.status === 200));
  assert.equal(simultaneous[0].body.id, simultaneous[1].body.id);
  assert.equal(await PaymentOrder.countDocuments({ businessId, source: 'dsi', purchaseId: '13' }), 1);
  assert.equal((await request('/purchases/14/payment-order?source=dsi', 'POST', {})).status, 400);

  const lateProduct = await Product.create({ businessId, name: 'Entrega demorada', cost: 4, price: 8, profitPercentage: 100, stock: 2 });
  await Product.updateOne({ _id: product._id }, { $set: { cost: 12, price: 15, profitPercentage: 25 } });
  const editPayload = {
    ...payload,
    version: localDetail.body.purchase.__v,
    notes: 'Llegó el resto del pedido',
    items: [
      { productId: product.id, quantity: 5, cost: 8 },
      { productId: lateProduct.id, quantity: 1, cost: 7, profitPercentage: 50 },
    ],
  };
  const [firstEdit, secondEdit] = await Promise.all([
    request(`/purchases/${purchaseId}`, 'PUT', editPayload),
    request(`/purchases/${purchaseId}`, 'PUT', editPayload),
  ]);
  assert.deepEqual([firstEdit.status, secondEdit.status].sort(), [200, 409]);
  const edited = await request(`/purchases/${purchaseId}?source=local`);
  assert.equal(edited.body.purchase.createdAt, localDetail.body.purchase.createdAt);
  assert.equal(edited.body.purchase.notes, editPayload.notes);
  assert.equal(edited.body.purchase.total, 47);
  assert.equal(edited.body.purchase.__v, editPayload.version + 1);
  assert.deepEqual(edited.body.items.map((item: { quantity: number }) => item.quantity), [5, 1]);
  assert.equal(edited.body.paymentOrders[0].amount, 24);
  const existingProduct = await Product.findById(product._id);
  assert.equal(existingProduct?.stock, 12);
  assert.equal(existingProduct?.cost, 12);
  assert.equal(existingProduct?.price, 15);
  const receivedProduct = await Product.findById(lateProduct._id);
  assert.equal(receivedProduct?.stock, 3);
  assert.equal(receivedProduct?.price, 10.5);
  assert.equal(await StockMovement.countDocuments({ businessId, productId: product._id, type: 'IN', reason: 'PURCHASE', quantity: 2 }), 1);

  const correction = { ...editPayload, version: edited.body.purchase.__v, items: [{ productId: product.id, quantity: 4, cost: 8 }] };
  await Product.updateOne({ _id: lateProduct._id }, { $set: { stock: 0 } });
  assert.equal((await request(`/purchases/${purchaseId}`, 'PUT', correction)).status, 409);
  assert.equal((await Product.findById(product._id))?.stock, 12);
  assert.equal(await PurchaseItem.countDocuments({ purchaseId }), 2);
  await lateProduct.deleteOne();
  assert.equal((await request(`/purchases/${purchaseId}?source=local`)).body.items[1].productId._id, lateProduct.id);
  assert.equal((await request(`/purchases/${purchaseId}`, 'PUT', correction)).status, 200);
  assert.equal((await Product.findById(product._id))?.stock, 11);
  assert.equal(await StockMovement.countDocuments({ businessId, productId: product._id, type: 'OUT', reason: 'PURCHASE', quantity: 1 }), 1);
  assert.equal((await request(`/purchases/${foreignPurchase.id}`, 'PUT', correction)).status, 404);
  assert.equal((await request('/purchases/10?source=dsi', 'PUT', correction)).status, 400);
});
