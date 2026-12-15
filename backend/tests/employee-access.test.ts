import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { app } from '../src/app';
import { startSession } from '../src/services/sessions.service';
import { verifyToken } from '../src/utils/jwt';
import { accountToken } from './helpers/auth';
import { User } from '../src/models/User';
import { Business } from '../src/models/Business';
import { Customer } from '../src/models/Customer';
import { Sale } from '../src/models/Sale';
import { Supplier } from '../src/models/Supplier';

test('vendedor opera con datos acotados y las operaciones administrativas requieren admin', async t => {
  await mongoose.connect('mongodb://127.0.0.1:27028/?replicaSet=milanLocal', { dbName: 'access-' + randomUUID() });
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  process.env.JWT_SECRET = randomUUID();
  const server = app.listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await mongoose.connection.dropDatabase();
    mongoose.connection.removeAllListeners('disconnected');
    await mongoose.disconnect();
  });
  await new Promise(resolve => server.once('listening', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port;
  const business = await Business.create({ name: 'Milan', address: 'Local' });
  const id = String(business._id);
  const seller = await accountToken(id, 'employee');
  const admin = await accountToken(id);
  async function call(path: string, method = 'GET', body?: unknown, token = seller, status = 200) {
    const response = await fetch(base + path, {
      method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const result = await response.text();
    assert.equal(response.status, status, method + ' ' + path + ' ' + result);
    return result ? JSON.parse(result) : null;
  }
  const fakeId = new Types.ObjectId();
  const { userId, email, role, businessId } = verifyToken(seller);
  const second = await startSession({ userId, email, role, businessId }, 'Firefox Windows');
  const foreign = await accountToken(new Types.ObjectId());
  const sessions = '/auth/sessions';
  const presence = '/auth/presence';
  await call(presence, 'POST', { section: '/sales' }, second, 204);
  const active = await call(sessions, 'GET', undefined, admin);
  assert.equal(active.length, 3);
  const target = active.find((row: { section: string }) => row.section === '/sales');
  assert.equal(target.device, 'Firefox · Windows');
  assert.equal(target.token, undefined);
  assert.equal(target.current, false);
  const closePath = sessions + '/' + target.id;
  await call(sessions, 'GET', undefined, seller, 403);
  await call(closePath, 'DELETE', undefined, seller, 403);
  await call(closePath, 'DELETE', undefined, foreign, 404);
  await call(sessions + '/' + verifyToken(admin).sid, 'DELETE', undefined, admin, 400);
  await call(closePath, 'DELETE', undefined, admin, 204);
  await call(presence, 'POST', {}, second, 401);
  await call('/sales', 'GET', undefined, second, 401);
  await call(presence, 'POST', {}, seller, 204);
  const employees = '/settings/employees';
  const employeePath = employees + '/' + userId;
  await call(employees, 'GET', undefined, seller, 403);
  await call(employeePath, 'PATCH', { enabled: false }, seller, 403);
  await call(employeePath, 'PATCH', { enabled: false }, foreign, 404);
  await call(employees + '/' + verifyToken(admin).userId, 'PATCH', { enabled: false }, admin, 404);
  await call(employeePath, 'PATCH', { password: 'short' }, admin, 400);
  await call(employeePath, 'PATCH', { enabled: false, role: 'admin' }, admin, 400);
  await call('/auth/logout', 'POST', {}, foreign, 204);
  await call(sessions, 'GET', undefined, foreign, 401);

  assert.deepEqual(await call('/purchase-orders'), { items: [] });
  await call(`/purchase-orders/${fakeId}`, 'DELETE', undefined, seller, 403);
  for (const path of ['/analytics/sales-today', '/settings', '/customers/commission', '/cash-register/history',
    '/cash-register/summary-month', '/cash-register/closures', '/exports/sales', '/dsi-history/ventas',
    '/notifications', '/sales/history/31', '/purchases?source=dsi']) {
    await call(path, 'GET', undefined, seller, 403);
  }
  for (const [path, method] of [[`/sales/${fakeId}`, 'DELETE'], [`/sales/${fakeId}/credit-note`, 'POST'],
    [`/products/${fakeId}`, 'DELETE'], ['/settings/business', 'PUT']]) {
    await call(path, method, {}, seller, 403);
  }
  await call('/products/categories', 'POST', { name: 'Fragancias' }, admin, 201);
  const fields = { name: 'Perfume', category: 'Fragancias', cost: 10, price: 17, stock: 10, minimumStock: 0 };
  await call('/products', 'POST', { ...fields, profitPercentage: 90 }, seller, 403);
  const product = await call('/products', 'POST', fields, seller, 201);
  assert.equal(product.profitPercentage, 70);
  const productPath = '/products/' + product._id;
  await call(productPath, 'DELETE', undefined, seller, 403);
  const codes = Array.from({ length: 150 }, (_, i) => String(7798184680000 + i));
  const withCodes = await call(productPath, 'PUT', { ...fields, profitPercentage: 70, alternateBarcodes: codes });
  assert.deepEqual(withCodes.alternateBarcodes, codes);
  const conflict = await call('/products', 'POST', { ...fields, name: 'Otro', barcode: codes[89] }, seller, 409);
  assert.ok(conflict.message.includes(codes[89]));
  assert.ok(conflict.message.includes('Perfume'));
  for (const token of [seller, admin]) {
    const updated = await call(productPath, 'PUT', { cost: 12, profitPercentage: 50, stock: 11 }, token);
    assert.equal(updated.profitPercentage, 50);
    assert.equal(updated.price, 18);
    assert.equal(updated.stock, 11);
    await call(productPath, 'PUT', { ...fields, profitPercentage: 70 }, token);
  }
  const edited = await call('/products/' + product._id, 'PUT', { price: 20, cost: 12 });
  assert.equal(edited.price, 20);
  assert.equal((await call('/products')).items[0].profitPercentage, 67);
  assert.equal((await call('/products', 'GET', undefined, admin)).items[0].profitPercentage, 67);
  const previewPath = '/products/price-updates/preview';
  const applyPath = '/products/price-updates/apply';
  const productId = product._id;
  const preview = await call(previewPath, 'POST', { productIds: [productId], percentage: 25 });
  assert.deepEqual(preview, [{ productId, name: fields.name, currentPrice: 20, newPrice: 25 }]);
  const adjustment = { products: [{ productId, currentPrice: 20 }], percentage: 25 };
  await call(applyPath, 'POST', { ...adjustment, profitPercentage: 90 }, seller, 403);
  assert.deepEqual(await call(applyPath, 'POST', adjustment), { updatedCount: 1 });
  await call(applyPath, 'POST', adjustment, seller, 409);
  const adjusted = (await call('/products')).items[0];
  assert.equal(adjusted.price, 25);
  assert.equal(adjusted.profitPercentage, 108);
  await call(applyPath, 'POST', { products: [{ productId, currentPrice: 25 }], percentage: -20 });
  assert.equal((await call('/products')).items[0].price, 20);
  const supplier = await call('/suppliers', 'POST', { name: 'Distribuidor' }, seller, 201);
  assert.ok(await Supplier.exists({ _id: supplier.id, businessId: id }));
  await call('/suppliers/' + supplier.id, 'PUT', { name: 'Otro' }, seller, 403);
  const purchase = await call('/purchases', 'POST', { supplierId: supplier.id, invoiceNumber: 'A-1',
    items: [{ productId, quantity: 1, cost: 120000 }] }, seller, 201);
  const purchasePath = '/purchases/' + purchase.purchase._id;
  const line = { productId, quantity: 1, cost: 12 };
  const correction = { version: purchase.purchase.__v, invoiceNumber: 'A-1', items: [line] };
  await call(purchasePath + '?source=dsi', 'PUT', correction, seller, 403);
  await call(purchasePath, 'PUT', { ...correction, items: [{ ...line, profitPercentage: 90 }] }, seller, 403);
  assert.equal((await call(purchasePath, 'PUT', correction)).purchase.total, 12);
  await call(purchasePath, 'PUT', correction, seller, 409);
  const correctedProduct = (await call('/products')).items[0];
  assert.equal(correctedProduct.stock, 11);
  assert.equal(correctedProduct.cost, 12);
  assert.equal(correctedProduct.profitPercentage, 67);
  await call('/purchases/' + purchase.purchase._id + '/payment-order?source=local', 'POST', {});
  assert.equal((await call('/suppliers/' + supplier.id + '/purchases')).items.length, 1);
  const cash = await call('/cash-register/open', 'POST', { openingCash: 50 }, seller, 201);
  assert.deepEqual(Object.keys(cash).sort(), ['id', 'status']);
  assert.deepEqual(await call('/cash-register'), { currentSession: cash });
  const createdCustomer = await call('/customers', 'POST', { name: 'Cliente' }, seller, 201);
  const customer = await Customer.findOneAndUpdate(
    { _id: createdCustomer.id, businessId: id }, { $set: { dsiId: 28 } }, { new: true },
  ).orFail();
  const result = await call('/sales', 'POST', { customerId: customer.id, initialPayment: 5, paymentMethod: 'cash',
    printRequested: true, items: [{ productId: product._id, quantity: 1, price: 20 }] }, seller, 201);
  const saleId = result.sale.id;
  assert.equal(result.sale.total, 20);
  for (const row of [(await call('/sales/operational?page=1')).items[0], (await call('/sales'))[0]]) {
    assert.equal(row.id, saleId);
    for (const field of ['total', 'paymentBreakdown', 'customer', 'ticketPayload', 'items', 'fiscalInvoice']) assert.equal(row[field], undefined);
  }
  const historyUrl = '/sales/history?from=1970-01-01&to=2099-12-31&page=1';
  const historyRow = (await call(historyUrl)).items.find((row: { id: string }) => row.id === saleId);
  assert.equal(historyRow.paymentMethod, 'cash');
  assert.equal(historyRow.customer.name, 'Cliente');
  assert.equal(historyRow.itemCount, 1);
  for (const field of ['total', 'subtotal', 'paymentBreakdown', 'ticketPayload', 'fiscalInvoice']) {
    assert.equal(historyRow[field], undefined);
  }
  assert.equal((await call(historyUrl, 'GET', undefined, admin)).items[0].total, 20);
  const soldItem = result.items[0];
  const detail = await call('/sales/' + saleId);
  assert.equal(detail.billingStatus, 'not_applicable');
  assert.equal(detail.paymentMethod, 'cash');
  assert.equal(detail.soldBy.name, 'Operador de prueba');
  assert.deepEqual(detail.items, [{ id: soldItem.id, name: 'Perfume', quantity: 1 }]);
  for (const field of ['total', 'subtotal', 'discountAmount', 'paymentBreakdown', 'customer', 'ticketPayload', 'fiscalInvoice']) {
    assert.equal(detail[field], undefined);
  }
  await Sale.updateOne({ _id: saleId }, { billingStatus: 'billed' });
  assert.equal((await call('/sales/' + saleId)).billingStatus, 'billed');
  assert.equal((await call('/sales/' + saleId + '/reprint', 'POST', {})).total, 20);
  const [client] = await call('/customers');
  assert.equal(client.outstandingBalance, 15);
  assert.equal(client.purchasesCount, undefined);
  assert.equal(client.totalSpent, undefined);
  await call('/customers/' + customer.id, 'PUT', { name: 'Otro' }, seller, 403);
  await call('/customers/' + customer.id, 'DELETE', undefined, seller, 403);
  const month = await call('/customers/operational-sales');
  const monthRow = month.sales.find((row: { id: string }) => row.id === saleId);
  assert.equal(monthRow.balance, 15);
  assert.equal(monthRow.total, undefined);
  assert.equal(monthRow.paid, undefined);
  assert.equal(month.commission, undefined);

  const printPath = '/customers/monthly-sales-print';
  const report = await call(printPath);
  assert.equal(report.from, month.to.slice(0, 8) + '01');
  assert.equal(report.to, month.to);
  assert.equal(report.sales.length, 1);
  assert.equal(report.sales[0].total, 20);
  assert.equal(report.sales[0].name, customer.name);
  assert.deepEqual(await call(printPath, 'GET', undefined, admin), report);
  assert.deepEqual((await call(printPath, 'GET', undefined, await accountToken(new Types.ObjectId(), 'employee'))).sales, []);
  for (const field of ['commission', 'initialPayment', 'paymentBreakdown', 'accountReceipts', 'fiscalInvoice']) {
    assert.equal(report.sales[0][field], undefined);
  }
  const outstanding = '/customers/outstanding-sales';
  const debts = await call(outstanding);
  assert.equal(debts.length, 1);
  assert.equal(debts[0].id, saleId);
  assert.equal(debts[0].balance, 15);
  assert.equal(debts[0].hasPayments, true);
  assert.deepEqual(await call(outstanding, 'GET', undefined, admin), debts);
  for (const field of ['total', 'paid', 'initialPayment', 'receipts', 'items']) assert.equal(debts[0][field], undefined);
  const [balance] = await call('/customers/' + customer.id + '/account');
  assert.equal(balance.balance, 15);
  for (const field of ['total', 'paid', 'initialPayment', 'receipts']) assert.equal(balance[field], undefined);
  assert.deepEqual(balance.items, [{ name: 'Perfume', quantity: 1 }]);
  await call('/customers/' + customer.id + '/account-receipts', 'POST', {
    source: 'milan', sourceId: saleId, reference: randomUUID(), method: 'cash', amount: 15,
  }, seller, 204);
  const [paidSale] = await call('/customers/' + customer.id + '/account');
  assert.equal(paidSale.balance, 0);
  assert.deepEqual(await call(outstanding), []);
  assert.equal(paidSale.hasPayments, true);

  await Sale.collection.insertOne({
    businessId: business._id, source: 'dsi', IdEntidad: 28, IdMovimiento: 31, Tipo: 'F', FechaBaja: null,
    Fecha: '2025-01-03', Numero: '00000031', ImpTotal: 120, Signo: 1, detalle: [
      { Renglon: 1, CodArticulo: '010', Descripcion: 'Artículo histórico', Cantidad: 2, ImpUnitario: 60, ImpNeto: 120 },
    ],
  });
  // Migrated DSI rows also carry Milan fields, but their payments are linked by movement.
  await Sale.collection.updateOne({ IdMovimiento: 31 }, { $set: {
    customerId: customer._id, status: 'completed', total: 120, initialPayment: 0, createdAt: new Date(),
    imputaciones: [{ Tipo: 'P', IdImputacion: 32, Importe: 120 }],
  } });
  await Sale.db.db!.collection('receipts').insertOne({
    businessId: business._id, source: 'dsi', IdEntidad: 28, IdMovimiento: 32, Fecha: '2025-01-03',
  });
  const account = await call('/customers/' + customer.id + '/account');
  assert.equal(account.length, 2);
  assert.deepEqual(await call(outstanding), []);
  assert.equal((await call('/customers'))[0].outstandingBalance, 0);
  const summary = await call('/customers/' + customer.id, 'GET', undefined, admin);
  assert.equal(summary.outstandingBalance, 0);
  assert.equal(summary.purchasesCount, 2);
  const monthly = await call('/customers/operational-sales');
  assert.deepEqual(monthly.sales.map((row: { balance: number }) => row.balance), [0, 0]);
  const commission = await call('/customers/commission', 'GET', undefined, admin);
  assert.equal(commission.salesTotal, 140);
  assert.equal(commission.sales.find((row: { total: number }) => row.total === 120).paid, 120);
  await call('/customers/' + customer.id + '/account-receipts', 'POST', {
    source: 'dsi', sourceId: '31', reference: randomUUID(), method: 'cash', amount: 120,
  }, seller, 400);
  const history = account.find((row: { id: string }) => row.id === 'dsi-31');
  assert.equal(history.balance, 0);
  assert.deepEqual(history.items, [{ name: 'Artículo histórico', quantity: 2 }]);
  assert.equal(history.total, undefined);
  assert.ok(!(await call(historyUrl)).items.some((row: { id: string }) => row.id === 'historico-31'));
  assert.ok((await call(historyUrl, 'GET', undefined, admin)).items.some((row: { id: string }) => row.id === 'historico-31'));
  const doc = await call('/customers/' + customer.id + '/account/31/reprint', 'POST', {});
  assert.equal(doc.sale.total, 120);
  await call('/customers/' + fakeId + '/account/31/reprint', 'POST', {}, seller, 404);
  await Sale.collection.updateOne({ IdMovimiento: 31 }, {
    $set: { milanReceiptCorrection: { receiptId: 32, originalAmount: 120 } },
  });
  const reopenedAccount = await call('/customers/' + customer.id + '/account');
  const collectible = reopenedAccount.find((row: { id: string }) => row.id === 'dsi-31');
  assert.equal(collectible.balance, 120);
  assert.equal(collectible.source, 'dsi');
  assert.equal(collectible.sourceId, '31');
  assert.equal((await call('/customers'))[0].outstandingBalance, 120);
  const [oldDebt] = await call(outstanding);
  assert.equal(oldDebt.id, 'dsi-31');
  assert.equal(oldDebt.balance, 120);
  assert.equal(oldDebt.hasPayments, false);
  const partial = { source: 'dsi', sourceId: '31', reference: randomUUID(), method: 'transfer', amount: 30 };
  await call('/customers/' + customer.id + '/account-receipts', 'POST', partial, seller, 204);
  await call('/customers/' + customer.id + '/account-receipts', 'POST', partial, seller, 204);
  assert.deepEqual((await call(outstanding)).map((row: { balance: number }) => row.balance), [90]);
  await call('/cash-register/' + cash.id + '/close', 'POST', {}, seller, 400);
  assert.deepEqual(await call('/cash-register/' + cash.id + '/close', 'POST', { actualCash: 70 }), { id: cash.id, status: 'closed' });
  assert.ok((await call('/cash-register/closures/' + cash.id, 'GET', undefined, admin)).closureTicketPayload);
  const staff = await call(employees, 'GET', undefined, admin);
  assert.equal(staff.length, 1);
  assert.equal(staff[0].password, undefined);
  const newEmployee = { username: 'Caja.02', password: randomUUID() };
  await call(employees, 'POST', newEmployee, '', 401);
  await call(employees, 'POST', newEmployee, seller, 403);
  await call(employees, 'POST', { ...newEmployee, role: 'admin' }, admin, 400);
  await call(employees, 'POST', { ...newEmployee, businessId: String(fakeId) }, admin, 400);
  await call(employees, 'POST', { ...newEmployee, password: 'abc' }, admin, 400);
  await call(employees, 'POST', { ...newEmployee, username: 'con espacio' }, admin, 400);
  const created = await call(employees, 'POST', newEmployee, admin, 201);
  assert.equal(created.identifier, 'caja.02');
  assert.equal(created.enabled, true);
  assert.equal(created.password, undefined);
  await call(employees, 'POST', { ...newEmployee, username: ' caja.02 ' }, admin, 409);
  const createdLogin = await call('/auth/login', 'POST', { identifier: 'caja.02', password: newEmployee.password });
  assert.equal(createdLogin.user.role, 'employee');
  assert.equal(createdLogin.user.businessId, id);
  await call(employees, 'POST', newEmployee, createdLogin.token, 403);
  await call('/auth/logout', 'POST', {}, createdLogin.token, 204);

  const browserId = randomUUID().replaceAll('-', '');
  const browserLogin = { identifier: 'caja.02', password: newEmployee.password, browserId };
  const otherBrowser = { ...browserLogin, browserId: randomUUID().replaceAll('-', '') };
  const first = await call('/auth/login', 'POST', browserLogin);
  const firstSid = verifyToken(first.token).sid;
  const labelPath = sessions + '/' + firstSid + '/label';
  await call(labelPath, 'PATCH', { name: 'Caja 1' }, first.token, 403);
  await call(labelPath, 'PATCH', { name: 'Caja 1' }, await accountToken(new Types.ObjectId()), 404);
  await call(labelPath, 'PATCH', { name: 'Caja 1' }, admin, 204);
  await call('/auth/login', 'POST', { ...browserLogin, password: randomUUID() }, seller, 401);
  await call(presence, 'POST', { section: '/sales' }, first.token, 204);
  const other = await call('/auth/login', 'POST', otherBrowser);
  const repeated = await Promise.all([1, 2].map(() => call('/auth/login', 'POST', browserLogin)));
  await call(presence, 'POST', {}, first.token, 401);
  await call('/auth/logout', 'POST', {}, first.token, 401);
  await call(sessions + '/' + firstSid, 'DELETE', undefined, admin, 404);
  const devices = (await call(sessions, 'GET', undefined, admin))
    .filter((row: { user: string }) => row.user === 'caja.02');
  assert.equal(devices.length, 2);
  const named = devices.find((row: { browserName: string }) => row.browserName === 'Caja 1');
  assert.match(named.browserCode, /^[A-F0-9]{6}$/);
  assert.equal(named.section, '');
  assert.equal(named.browserKey, undefined);
  assert.equal(named.browserId, undefined);
  assert.equal(repeated.filter(row => verifyToken(row.token).sid === named.id).length, 1);
  for (const row of repeated) {
    await call(presence, 'POST', {}, row.token, verifyToken(row.token).sid === named.id ? 204 : 401);
  }
  await call(sessions + '/' + named.id, 'DELETE', undefined, admin, 204);
  await call(presence, 'POST', {}, other.token, 204);
  const reopened = await call('/auth/login', 'POST', browserLogin);
  const sameDevice = (await call(sessions, 'GET', undefined, admin))
    .find((row: { id: string }) => row.id === verifyToken(reopened.token).sid);
  assert.equal(sameDevice.browserCode, named.browserCode);
  assert.equal(sameDevice.browserName, 'Caja 1');
  await call('/auth/logout', 'POST', {}, reopened.token, 204);
  await call('/auth/logout', 'POST', {}, other.token, 204);

  await Sale.collection.updateOne({ businessId: business._id, IdMovimiento: 31 }, {
    $set: { imputaciones: [{ Tipo: 'C', IdImputacion: 99, Importe: 10 }] },
  });
  await Sale.collection.insertOne({ businessId: business._id, source: 'dsi', IdEntidad: 28, IdMovimiento: 99, Tipo: 'C', FechaBaja: null });
  const testSale = { businessId: business._id, customerId: customer._id, total: 55, initialPayment: 0, createdAt: new Date('2024-01-01') };
  await Sale.collection.insertMany([
    { ...testSale, status: 'completed' }, { ...testSale, status: 'pending_billing' },
    { ...testSale, status: 'cancelled' }, { ...testSale, status: 'completed', businessId: new Types.ObjectId() },
    { ...testSale, status: 'completed', initialPayment: 55 },
    { ...testSale, status: 'completed', accountReceipts: [{ amount: 60 }] },
  ]);
  const pending = await call(outstanding);
  assert.deepEqual(pending.map((row: { balance: number }) => row.balance), [55, 80]);
  assert.equal(pending[0].hasPayments, false);
  assert.equal(pending[1].hasPayments, true);

  const password = randomUUID();
  const credentials = { identifier: email, password };
  await call(employeePath, 'PATCH', { password }, admin, 204);
  await call(presence, 'POST', {}, seller, 401);
  const firstLogin = await call('/auth/login', 'POST', credentials);
  const another = await call('/auth/login', 'POST', credentials);
  await call(employeePath, 'PATCH', { enabled: false }, admin, 204);
  const blocked = await call('/auth/login', 'POST', credentials, seller, 403);
  assert.equal(blocked.message, 'Tu usuario está deshabilitado. Por favor, contactate con el administrador.');
  assert.equal(blocked.token, undefined);
  const wrong = await call('/auth/login', 'POST', { identifier: email, password: randomUUID() }, seller, 401);
  assert.equal(wrong.message, 'Usuario o contraseña inválidos');
  assert.equal((await call(sessions, 'GET', undefined, admin)).length, 1);
  const newKey = { password: randomUUID() };
  await call(employeePath, 'PATCH', newKey, admin, 204);
  await call('/auth/login', 'POST', { identifier: email, ...newKey }, seller, 403);
  await call(employeePath, 'PATCH', { enabled: true }, admin, 204);
  await call('/auth/login', 'POST', credentials, seller, 401);
  for (const old of [firstLogin, another]) await call(presence, 'POST', {}, old.token, 401);
  const fresh = await call('/auth/login', 'POST', { identifier: email, ...newKey });
  await call(presence, 'POST', {}, fresh.token, 204);
  await User.deleteOne({ _id: userId, businessId: id, role: 'employee' });
  await call(presence, 'POST', {}, fresh.token, 401);
  await call('/products', 'GET', undefined, seller, 401);
});
