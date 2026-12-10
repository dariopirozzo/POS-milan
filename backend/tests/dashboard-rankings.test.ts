import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import mongoose, { Types } from 'mongoose';
import { AnalyticsService } from '../src/services/analytics.service';

test('rankings del panel se calculan en segundo plano, se comparten y se recuperan de errores', async (t) => {
  await mongoose.connect('mongodb://127.0.0.1:27028/?replicaSet=milanLocal', {
    dbName: `milan-dashboard-test-${randomUUID()}`, serverSelectionTimeoutMS: 3000, monitorCommands: true,
  });
  t.after(async () => {
    await mongoose.connection.dropDatabase();
    mongoose.connection.removeAllListeners('disconnected');
    await mongoose.disconnect();
  });

  const db = mongoose.connection.db!;
  const business = new Types.ObjectId();
  const otherBusiness = new Types.ObjectId();
  const product = new Types.ObjectId();
  const completed = new Types.ObjectId();
  const credit = new Types.ObjectId();
  const cancelled = new Types.ObjectId();
  const other = new Types.ObjectId();
  await db.collection('products').insertOne({ _id: product, name: 'Producto', cost: 5, category: 'General' });
  await db.collection('products').insertMany([
    { businessId: business, stock: 5, minimumStock: 5 },
    { businessId: business, stock: 6, minimumStock: 5 },
    { businessId: business, stock: 0 },
    { businessId: otherBusiness, stock: 0, minimumStock: 5 },
  ]);
  await db.collection('sales').insertMany([
    { _id: completed, businessId: business, status: 'completed' },
    { _id: credit, businessId: business, Tipo: 'C' },
    { _id: cancelled, businessId: business, status: 'cancelled' },
    { _id: other, businessId: otherBusiness, status: 'completed' },
  ]);
  await db.collection('saleitems').insertMany([
    { saleId: completed, productId: product, quantity: 2, price: 10 },
    { saleId: credit, productId: product, quantity: 100, price: 10 },
    { saleId: cancelled, productId: product, quantity: 100, price: 10 },
    { saleId: other, productId: product, quantity: 100, price: 10 },
  ]);
  await db.collection('saleitems').createIndex({ saleId: 1 });

  let scans = 0;
  mongoose.connection.getClient().on('commandStarted', event => {
    if (event.commandName === 'aggregate' && event.command.pipeline?.some((stage: { $facet?: unknown }) => stage.$facet)) scans++;
  });
  const service = new AnalyticsService();
  assert.deepEqual(await service.getLowStockCount(String(business)), { count: 2 });
  const secondInstance = new AnalyticsService();
  const initial = await Promise.all([
    service.getDashboardRankings(String(business)),
    secondInstance.getDashboardRankings(String(business)),
  ]);
  assert.ok(initial.some(result => result.status === 'pending'));

  async function waitFor(predicate: () => Promise<boolean>) {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      if (await predicate()) return;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw new Error('El ranking no se actualizó a tiempo');
  }
  const cache = db.collection('dashboardrankings');
  await waitFor(async () => Boolean((await cache.findOne({ _id: business }))?.updatedAt));
  const first = await secondInstance.getDashboardRankings(String(business));
  assert.equal(first.status, 'ready');
  if (first.status !== 'ready') throw new Error('Ranking no disponible');
  assert.equal(first.top[0].quantitySold, 2);
  assert.equal(first.profit[0].estimatedProfit, 10);
  assert.equal(scans, 1);

  await db.collection('saleitems').insertOne({ saleId: completed, productId: product, quantity: 3, price: 10 });
  await cache.updateOne({ _id: business }, { $set: { updatedAt: new Date(0) } });
  const stale = await service.getDashboardRankings(String(business));
  assert.equal(stale.status, 'ready');
  if (stale.status !== 'ready') throw new Error('Ranking no disponible');
  assert.equal(stale.refreshing, true);
  assert.equal(stale.top[0].quantitySold, 2);
  await waitFor(async () => (await cache.findOne({ _id: business }))?.rankings?.top?.[0]?.quantitySold === 5);

  await db.collection('saleitems').insertOne({ saleId: completed, productId: product, quantity: 1, price: 'inválido' });
  await cache.updateOne({ _id: business }, { $set: { updatedAt: new Date(0) } });
  await service.getDashboardRankings(String(business));
  await waitFor(async () => Boolean((await cache.findOne({ _id: business }))?.errorAt));
  const failed = await service.getDashboardRankings(String(business));
  assert.equal(failed.status, 'ready');
  if (failed.status !== 'ready') throw new Error('Ranking anterior no disponible');
  assert.equal(failed.refreshError, true);
  assert.equal(failed.top[0].quantitySold, 5);

  await db.collection('saleitems').deleteOne({ saleId: completed, price: 'inválido' });
  await cache.updateOne({ _id: business }, { $set: { errorAt: new Date(0) } });
  await service.getDashboardRankings(String(business));
  await waitFor(async () => !(await cache.findOne({ _id: business }))?.errorAt);
  assert.equal((await service.getDashboardRankings(String(business))).status, 'ready');
});
