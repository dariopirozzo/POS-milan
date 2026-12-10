const { createReadStream } = require('node:fs');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { createInterface } = require('node:readline');
const { mongo: { MongoClient, ObjectId } } = require('mongoose');
const { migratePaymentOrders } = require('./migrate-payment-orders.cjs');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const directory = path.resolve(__dirname, '../../../.local/dsi');
const modules = { productos: ['productos', 'barras_huerfanas'], cajas: ['cajas'], ventas: ['recibos', 'ventas'], clientes: ['clientes'], proveedores: ['proveedores'], compras: ['compras'] };
const [stage, mode, ...extra] = process.argv.slice(2);
const hash = value => createHash('sha256').update(value).digest('hex');
const normalize = code => String(code ?? '').replace(/\s+/g, '').toLowerCase();
const localDate = value => new Date(value + '-03:00');
const saleDate = row => new Date(String(row.Fecha) + (row.FechaAlta?.slice(10) || 'T00:00:00') + '-03:00');
const collectionName = name => name === 'ventas' ? 'sales' : 'dsi_' + name;
const mongoUri = process.env.MONGODB_URI;
if (!mongoUri) throw Error('Configurá MONGODB_URI en backend/.env o en el entorno.');
const databaseName = new URL(mongoUri).pathname.slice(1) || 'pos-milan';

async function* rows(name) {
  const input = createReadStream(path.join(directory, name + '.ndjson'));
  const lines = createInterface({ input, crlfDelay: Infinity });
  try {
    for await (const line of lines) yield JSON.parse(line);
  } finally {
    lines.close();
    input.destroy();
  }
}

async function verify(name, entry) {
  const digest = createHash('sha256');
  let count = 0;
  for await (const chunk of createReadStream(path.join(directory, name + '.ndjson'))) {
    digest.update(chunk);
    for (const byte of chunk) if (byte === 10) count++;
  }
  if (digest.digest('hex') !== entry.sha256 || count !== entry.count) throw Error('Paquete alterado: ' + name);
}

async function productCodes() {
  const owners = new Map();
  for await (const row of rows('productos')) {
    if (row.FechaBaja) continue;
    for (const code of [row.CodArticulo, ...(row.barras ?? []).map(b => b.CodBarra)]) {
      const key = normalize(code);
      if (!key) continue;
      const previous = owners.get(key);
      owners.set(key, previous === undefined || previous === row.Id ? row.Id : null);
    }
  }
  return owners;
}

function toCustomer(row, businessId) {
  const text = value => String(value ?? '').trim() || undefined;
  const createdAt = localDate(row.FechaAlta);
  const cuit = text(row.CUIT)?.replace(/[-\s]/g, '');
  const weights = [5,4,3,2,7,6,5,4,3,2];
  if (cuit && (!/^\d{11}$/.test(cuit) ||
      (11 - weights.reduce((sum, weight, i) => sum + weight * Number(cuit[i]), 0) % 11) % 11 !== Number(cuit[10]))) {
    throw Error('CUIT inválido para entidad ' + row.Id);
  }
  const conditionIvaReceptorId = { 1429: 1, 1431: 5, 1432: 6 }[row.IdCondIva];
  if (!conditionIvaReceptorId || !text(row.Nombre) || !Number.isFinite(+createdAt)) {
    throw Error('Datos de cliente DSI sin mapear: ' + row.Id);
  }
  const document = cuit ? { documentType: 80, documentNumber: cuit }
    : row.NroDoc > 0 ? { documentType: 96, documentNumber: String(row.NroDoc) } : {};
  return {
    businessId, dsiId: row.Id, name: text(row.Nombre), ...document,
    email: text(row.Email)?.toLowerCase(),
    phone: text(row.Telefono) ?? text(row.Celular),
    address: [row.Domicilio, row.Localidad, row.Provincia, row.CodPostal].map(text).filter(Boolean).join(', '),
    notes: text(row.ObsFacturacion),
    conditionIvaReceptorId,
    ...(row.FechaBaja ? { dsiArchivedAt: localDate(row.FechaBaja) } : {}),
    createdAt, updatedAt: createdAt,
  };
}

function toSupplier(row, businessId) {
  const text = value => String(value ?? '').trim();
  const createdAt = localDate(row.FechaAlta);
  if (row.Tipo !== 'PR' || !text(row.Nombre) || !Number.isFinite(+createdAt)) {
    throw Error('Datos de proveedor DSI inválidos: ' + row.Id);
  }
  return {
    businessId, dsiId: row.Id, name: text(row.Nombre),
    email: text(row.Email).toLowerCase(), phone: text(row.Telefono) || text(row.Celular),
    documentNumber: text(row.CUIT),
    address: [row.Domicilio, row.Localidad, row.Provincia, row.CodPostal].map(text).filter(Boolean).join(', '),
    notes: text(row.ObsFacturacion), inactive: Boolean(row.FechaBaja),
    createdAt, updatedAt: createdAt,
  };
}

async function main() {
  if (!Object.hasOwn(modules, stage) || !['--validar', '--ensayo', '--aplicar'].includes(mode) || extra.length) {
    throw Error('Uso: npm run dsi -- productos|cajas|ventas|clientes|proveedores|compras --validar|--ensayo|--aplicar');
  }
  const manifest = JSON.parse(await readFile(path.join(directory, 'manifest.json')));
  for (const name of modules[stage]) await verify(name, manifest[name]);
  const signature = hash(JSON.stringify(modules[stage].map(name => manifest[name])));
  const client = new MongoClient(mongoUri, { serverSelectionTimeoutMS: 10000 });
  try {
    await client.connect();
    const live = client.db(databaseName);
    const businesses = await live.collection('businesses').find({}, { projection: { _id: 1 } }).limit(2).toArray();
    if (businesses.length > 1 || (!businesses.length && mode !== '--validar')) throw Error('Se esperaba exactamente un comercio en la base destino.');
    const businessId = businesses[0]?._id ?? new ObjectId('000000000000000000000001');
    const db = mode === '--ensayo' ? client.db('milan-dsi-ensayo') : live;
    const control = db.collection('dsi_migraciones');
    const stageId = businessId.toHexString() + ':' + stage;
    const current = await control.findOne({ _id: stageId });
    if (current && current.signature !== signature) throw Error('El destino contiene otra exportación de este módulo.');
    const owners = stage === 'productos' ? await productCodes() : new Map();
    if (stage === 'productos' && process.env.DSI_RECOVER_WIPE !== 'true') {
      const native = db.collection('products').find({ businessId, dsiId: { $exists: false } }, { projection: { barcode: 1, alternateBarcodes: 1 } });
      for await (const item of native) {
        if ([item.barcode, ...(item.alternateBarcodes ?? [])].some(code => owners.has(normalize(code)))) {
          throw Error('Un código DSI ya pertenece a un producto local: ' + item._id);
        }
      }
    }
    if (stage === 'clientes') {
      const salesMigration = await control.findOne({ _id: businessId.toHexString() + ':ventas', completedAt: { $exists: true } });
      if (!salesMigration && mode !== '--validar') throw Error('La base de destino debe tener el historial de ventas DSI completo.');
      const seenIds = new Set(), seenDocuments = new Set();
      const existing = process.env.DSI_RECOVER_WIPE === 'true' ? [] : await db.collection('customers').find({ businessId, dsiId: { $exists: false }, documentNumber: { $type: 'string' } }).toArray();
      const existingDocuments = new Set(existing.map(row => row.documentNumber.replace(/\D/g, '')));
      for await (const row of rows('clientes')) {
        const customer = toCustomer(row, businessId);
        if (seenIds.has(row.Id)) throw Error('Id DSI repetido: ' + row.Id);
        seenIds.add(row.Id);
        if (customer.documentNumber) {
          if (seenDocuments.has(customer.documentNumber) || existingDocuments.has(customer.documentNumber)) {
            throw Error('Documento en conflicto para entidad ' + row.Id);
          }
          seenDocuments.add(customer.documentNumber);
        }
      }
    }
    if (stage === 'proveedores') {
      const seen = new Set();
      for await (const row of rows('proveedores')) {
        toSupplier(row, businessId);
        if (seen.has(row.Id)) throw Error('Id de proveedor DSI repetido: ' + row.Id);
        seen.add(row.Id);
      }
    }
    if (stage === 'compras') {
      const suppliers = await control.findOne({ _id: businessId.toHexString() + ':proveedores', completedAt: { $exists: true } });
      if (!suppliers && mode !== '--validar') throw Error('Importá primero los proveedores DSI en el destino.');
      const ids = mode === '--validar'
        ? new Set((await readFile(path.join(directory, 'proveedores.ndjson'), 'utf8')).trim().split('\n').filter(Boolean).map(line => JSON.parse(line).Id))
        : new Set(await db.collection('dsi_proveedores').distinct('Id', { businessId }));
      const seen = new Set();
      for await (const row of rows('compras')) {
        if (row.TipoMov !== 'C' || !ids.has(row.IdEntidad) || seen.has(row.IdMovimiento)) throw Error('Compra DSI inválida: ' + row.IdMovimiento);
        seen.add(row.IdMovimiento);
      }
    }
    if (mode === '--validar') {
      console.log(stage, 'validado para', databaseName, modules[stage].map(name => [name, manifest[name].count]));
      return;
    }
    await control.updateOne({ _id: stageId, signature }, { $setOnInsert: { signature, businessId, startedAt: new Date() } }, { upsert: true });
    for (const name of modules[stage]) {
      const collection = db.collection(collectionName(name));
      const native = db.collection(name === 'clientes' ? 'customers' : name === 'proveedores' ? 'suppliers' : 'products');
      let archive = [], products = [], total = 0, active = 0;
      async function flush() {
        if (archive.length) await collection.bulkWrite(archive, { ordered: false });
        if (products.length) await native.bulkWrite(products, { ordered: false });
        archive = []; products = [];
      }
      for await (const row of rows(name)) {
        const key = row.Id ?? row.IdMovimiento ?? [row.IdArticulo, row.CodBarra, row.IdVariante];
        const id = new ObjectId(hash(JSON.stringify([businessId, name, key])).slice(0, 24));
        const importedSale = name === 'ventas' ? {
          source: 'dsi', createdAt: saleDate(row), updatedAt: saleDate(row),
          status: row.FechaBaja ? 'cancelled' : 'completed',
          subtotal: Math.abs(Number(row.ImpTotal ?? 0)), total: Math.abs(Number(row.ImpTotal ?? 0)),
          discountPercentage: 0, discountAmount: Number(row.ImpDescuento ?? 0),
          invoiceType: 'consumer_final', paymentMethod: 'cash', paymentBreakdown: [],
          billingStatus: /^\d{14}$/.test(String(row.CAE ?? '').trim()) ? 'billed' : 'not_applicable',
          ticketStatus: 'not_requested',
        } : {};
        archive.push({ updateOne: { filter: { _id: id, signature }, update: { $setOnInsert: { businessId, signature, ...row, ...importedSale } }, upsert: true } });
        if (name === 'productos' && !row.FechaBaja) {
          const alternateBarcodes = [...new Set((row.barras ?? []).map(b => normalize(b.CodBarra)).filter(code => owners.get(code) === row.Id && code !== normalize(row.CodArticulo)))];
          const createdAt = localDate(row.FechaAlta);
          if (!Number.isFinite(+createdAt) || !row.Descripcion?.trim() ||
              ![row.Costo, row.precio, row.Stock, row.StockCritico].every(n => Number.isFinite(n) && n >= 0)) throw Error('Producto inválido: ' + row.Id);
          const product = { businessId, dsiId: row.Id, name: row.Descripcion.trim(), barcode: row.CodArticulo.trim(), alternateBarcodes,
            category: row.categoria?.trim(), stock: row.Stock, minimumStock: row.StockCritico, price: row.precio, cost: row.Costo,
            profitPercentage: row.Costo > 0 ? Math.round(((row.precio - row.Costo) / row.Costo) * 100) : 0, createdAt, updatedAt: createdAt };
          products.push({ updateOne: { filter: { _id: id, dsiId: row.Id, businessId }, update: { $setOnInsert: product }, upsert: true } });
          active++;
        }
        if (name === 'clientes') {
          products.push({ updateOne: { filter: { _id: id, dsiId: row.Id, businessId }, update: { $setOnInsert: toCustomer(row, businessId) }, upsert: true } });
        }
        if (name === 'proveedores') {
          products.push({ updateOne: { filter: { _id: id, dsiId: row.Id, businessId }, update: { $setOnInsert: toSupplier(row, businessId) }, upsert: true } });
        }
        total++;
        if (archive.length === 500) await flush();
      }
      await flush();
      if (await collection.countDocuments({ businessId, signature }) !== manifest[name].count) throw Error('Diferencia de conteo: ' + name);
      if (name === 'productos' && await native.countDocuments({ businessId, dsiId: { $exists: true } }) !== active) throw Error('Diferencia en catálogo activo');
      if (name === 'clientes') {
        if (await native.countDocuments({ businessId, dsiId: { $exists: true } }) !== total) throw Error('Diferencia en clientes DSI');
        for (const history of ['sales', 'dsi_recibos']) {
          await db.collection(history).createIndex({ businessId: 1, IdEntidad: 1, IdMovimiento: -1 });
        }
      }
      if (name === 'proveedores' && await native.countDocuments({ businessId, dsiId: { $exists: true } }) !== total) throw Error('Diferencia en proveedores DSI');
      if (name === 'compras') {
        await collection.createIndex({ businessId: 1, Fecha: -1, IdMovimiento: -1 });
        await collection.createIndex({ businessId: 1, IdEntidad: 1 });
      }
      if (name === 'recibos') await collection.createIndex({ businessId: 1, UserAlta: 1, FechaAlta: 1 });
      if (name === 'ventas') await collection.createIndex({ businessId: 1, Fecha: -1 });
      if (name === 'productos') await collection.createIndex({ businessId: 1, CodArticulo: 1 });
      await collection.createIndex({ businessId: 1, [name === 'cajas' || name === 'productos' || name === 'clientes' || name === 'proveedores' ? 'Id' : name === 'barras_huerfanas' ? 'IdArticulo' : 'IdMovimiento']: 1 });
      console.log(db.databaseName, name, total, active ? '(' + active + ' activos)' : '');
    }
    if (stage === 'compras') console.log(await migratePaymentOrders(client, db, businessId));
    await control.updateOne({ _id: stageId, signature }, { $set: { completedAt: new Date() } });
  } finally {
    await client.close();
  }
}
module.exports = { toCustomer, toSupplier };

if (require.main === module) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
