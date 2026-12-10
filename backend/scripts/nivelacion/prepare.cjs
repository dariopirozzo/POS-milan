const { createHash } = require('node:crypto');
const { createReadStream, closeSync, openSync, writeFileSync, writeSync } = require('node:fs');
const { mkdir, mkdtemp, readFile, rename, rm } = require('node:fs/promises');
const { createInterface } = require('node:readline');
const path = require('node:path');
const { MongoClient, ObjectId, BSON: { EJSON } } = require('mongodb');
const { toCustomer, toSupplier } = require('../dsi/import.cjs');
const { buildPaymentOrders } = require('../dsi/migrate-payment-orders.cjs');

const plan = {
  users: ['conservar'],
  businesses: ['conservar configuración'],
  categories: ['cargar', 'businesses'],
  suppliers: ['cargar', 'businesses'],
  customers: ['cargar', 'businesses'],
  products: ['cargar', 'categories', 'suppliers'],
  cashregistersessions: ['cargar', 'businesses'],
  sales: ['cargar', 'customers'],
  saleitems: ['cargar', 'sales', 'products'],
  receipts: ['cargar', 'customers', 'sales'],
  purchases: ['cargar', 'suppliers'],
  purchaseitems: ['cargar', 'purchases', 'products'],
  paymentorders: ['cargar', 'purchases', 'suppliers'],
  stockmovements: ['cargar', 'products'],
  sequencecounters: ['cargar', 'products', 'paymentorders'],
  purchasedrafts: ['vaciar'],
  purchaseorderdrafts: ['vaciar'],
  arcaattempts: ['vaciar'],
  arca_access_tickets: ['vaciar'],
  arca_ticket_locks: ['vaciar'],
  systemnotifications: ['vaciar'],
  notificationdismissals: ['vaciar'],
  developermessages: ['vaciar'],
};

const inputs = [
  'rubros', 'articulos_fiscales', 'barras_huerfanas', 'productos', 'cajas',
  'clientes', 'proveedores', 'ventas', 'recibos', 'compras', 'ajustes_stock',
  'otros_comprobantes', 'transferencias_stock',
];
const sha = () => createHash('sha256');
const text = value => String(value ?? '').trim();
const code = value => text(value).replace(/\s+/g, '').toLowerCase();
const paymentNames = { EFE: 'cash', DEP: 'transfer' };
const zeroTotals = { cash: 0, transfer: 0, credit_card: 0, debit_card: 0 };
const vatFromLabel = { 'IVA 21%': 21, 'IVA 10.5%': 10.5, 'IVA 0%': 0, 'IVA EXENTO': 'exempt', 'IVA NO GRABADO': 'untaxed' };

function date(value, time) {
  const input = text(value);
  if (!/^\d{4}-\d{2}-\d{2}(T[\d:.]+)?$/.test(input)) throw Error('Fecha SQL inválida');
  const result = new Date(input + (input.includes('T') ? '' : time ?? 'T00:00:00') + '-03:00');
  if (!Number.isFinite(+result)) throw Error('Fecha SQL inválida');
  return result;
}

function nonNegative(value, context) {
  if (!Number.isFinite(value) || value < 0) throw Error('Importe, cantidad o stock inválido en ' + context);
  return value;
}

async function* rows(source, name) {
  const input = createReadStream(path.join(source, name + '.ndjson'));
  const reader = createInterface({ input, crlfDelay: Infinity });
  try {
    for await (const line of reader) yield JSON.parse(line);
  } finally {
    reader.close();
    input.destroy();
  }
}

async function readRows(source, name) {
  const result = [];
  for await (const row of rows(source, name)) result.push(row);
  return result;
}

async function verifySource(source) {
  const manifest = JSON.parse(await readFile(path.join(source, 'manifest.json'), 'utf8'));
  for (const name of inputs) {
    const digest = sha();
    let count = 0;
    for await (const chunk of createReadStream(path.join(source, name + '.ndjson'))) {
      digest.update(chunk);
      for (let offset = chunk.indexOf(10); offset !== -1; offset = chunk.indexOf(10, offset + 1)) count++;
    }
    if (manifest[name]?.count !== count || manifest[name]?.sha256 !== digest.digest('hex')) {
      throw Error('Origen incompleto o alterado: ' + name);
    }
  }
  return manifest;
}

async function inspectTarget() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw Error('Falta MONGODB_URI');
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
  try {
    const db = client.db(new URL(uri).pathname.slice(1) || 'pos-milan');
    const collections = await db.listCollections({}, { nameOnly: true }).toArray();
    if (collections.some(({ name, type }) => type !== 'collection' || !Object.hasOwn(plan, name))) {
      throw Error('Hay colecciones o vistas del destino sin una decisión explícita');
    }
    const [businesses, users] = await Promise.all([
      db.collection('businesses').find().limit(2).toArray(),
      db.collection('users').find({}, { projection: { businessId: 1 } }).limit(2).toArray(),
    ]);
    if (businesses.length !== 1 || users.length !== 1 || !businesses[0]._id.equals(users[0].businessId)) {
      throw Error('Se esperaba un usuario vinculado a un único comercio');
    }
    const business = businesses[0];
    const specs = Object.fromEntries(await Promise.all(collections.map(async ({ name }) => {
      const collection = db.collection(name);
      const [count, indexes] = await Promise.all([collection.estimatedDocumentCount(), collection.indexes()]);
      return [name, { count, indexes: indexes.filter(index => index.name !== '_id_') }];
    })));
    const counters = await db.collection('sequencecounters').find({ businessId: business._id }).toArray();
    return { name: db.databaseName, business, specs, counters };
  } finally {
    await client.close();
  }
}

function fileWriter(directory, name) {
  const file = name + '.ndjson';
  const fd = openSync(path.join(directory, file), 'wx', 0o600);
  const digest = sha();
  let count = 0;
  let closed = false;
  return {
    write(document) {
      const definedFields = Object.fromEntries(Object.entries(document).filter(([, value]) => value !== undefined));
      const line = EJSON.stringify(definedFields) + '\n';
      writeSync(fd, line);
      digest.update(line);
      count++;
    },
    finish() {
      if (closed) return;
      closeSync(fd);
      closed = true;
      return { file, count, sha256: digest.digest('hex') };
    },
  };
}

async function build(source, directory, target, origin) {
  const businessId = target.business._id;
  const id = (name, ...key) => new ObjectId(sha().update(JSON.stringify([String(businessId), name, ...key])).digest('hex').slice(0, 24));
  const writers = new Map();
  const stats = { sales: {}, purchaseDocuments: {}, receiptTenders: {}, saleItemsWithoutActiveProduct: 0,
    purchaseItemsWithoutActiveProduct: 0, stockRowsWithoutActiveProduct: 0, stockRowsSkipped: 0,
    duplicateAliasesExcluded: 0, cancelledReceipts: 0, salesWithoutKnownDirectTender: 0,
    missingSaleAllocations: 0, historicalShiftsWithoutClose: 0, discountFieldsOutsideSchema: 0 };
  const accumulate = (group, key, amount) => {
    const entry = group[key] ??= { count: 0, amountUnits: 0 };
    entry.count++;
    entry.amountUnits += Math.round(amount * 10000);
  };
  const add = (name, document) => writers.get(name).write(document);
  const categories = new Map();
  const customers = new Map();
  const suppliers = new Map();
  const products = new Map();
  const productByCode = new Map();
  const aliases = new Map();
  const allocationsByReceipt = new Map();
  const seenReceipts = new Set();
  const seenSales = new Set();
  const creditLinks = new Set();
  const counters = new Map(target.counters.map(row => [row.key, row.value]));
  const advance = (key, value) => {
    if (Number.isSafeInteger(value) && value >= 0) counters.set(key, Math.max(counters.get(key) ?? 0, value));
  };
  const stamp = new Date();
  const version = { createdAt: stamp, updatedAt: stamp };
  try {
    for (const [name, [action]] of Object.entries(plan)) {
      if (action === 'cargar' || action === 'vaciar') writers.set(name, fileWriter(directory, name));
    }
    for (const row of await readRows(source, 'rubros')) {
      const name = text(row.Descripcion);
      if (!name || categories.has(row.Id)) throw Error('Rubro inválido o duplicado');
      categories.set(row.Id, name);
      add('categories', { _id: id('categories', row.Id), businessId, dsiId: row.Id, code: row.Codigo, name,
        active: !row.FechaBaja, ...version });
    }
    const documents = new Set();
    for (const row of await readRows(source, 'clientes')) {
      const client = toCustomer(row, businessId);
      if (customers.has(row.Id) || (client.documentNumber && documents.has(client.documentNumber))) {
        throw Error('Cliente o documento duplicado: ' + row.Id);
      }
      if (client.documentNumber) documents.add(client.documentNumber);
      client._id = id('customers', row.Id);
      client.inactive = Boolean(row.FechaBaja);
      client.legacyDsi = row;
      customers.set(row.Id, client);
      add('customers', client);
    }
    for (const row of await readRows(source, 'proveedores')) {
      if (suppliers.has(row.Id)) throw Error('Proveedor duplicado: ' + row.Id);
      const supplier = { _id: id('suppliers', row.Id), ...toSupplier(row, businessId), legacyDsi: row };
      suppliers.set(row.Id, supplier);
      add('suppliers', supplier);
    }
    const fiscal = new Map((await readRows(source, 'articulos_fiscales')).map(row => [row.Id, row]));
    const catalog = await readRows(source, 'productos');
    for (const row of catalog) {
      const key = code(row.CodArticulo);
      const existing = productByCode.get(key);
      if (!key || (existing && !existing.FechaBaja && !row.FechaBaja)) throw Error('Código principal inválido o duplicado: ' + row.Id);
      if (!existing || !row.FechaBaja) productByCode.set(key, row);
      if (row.FechaBaja) continue;
      for (const alias of new Set((row.barras ?? []).map(bar => code(bar.CodBarra)).filter(Boolean))) {
        aliases.set(alias, aliases.has(alias) ? null : row.Id);
      }
    }
    for (const row of catalog) {
      if (row.FechaBaja) continue;
      const { iva, IdProveedor } = fiscal.get(row.Id);
      const vatTreatment = vatFromLabel[text(iva).toUpperCase().replace(',', '.')];
      if (vatTreatment === undefined) throw Error('IVA de artículo sin mapear: ' + row.Id + ' (' + iva + ')');
      const category = categories.get(row.IdRubro) ?? text(row.categoria);
      if (!category || ![...categories.values()].includes(category)) throw Error('Rubro de producto sin mapear: ' + row.Id);
      const supplier = suppliers.get(IdProveedor);
      const createdAt = date(row.FechaAlta);
      const barcode = text(row.CodArticulo);
      const alternateBarcodes = [...new Set((row.barras ?? []).map(bar => code(bar.CodBarra)).filter(Boolean))].filter(alias => {
        if (alias === code(barcode)) return false;
        const principal = productByCode.get(alias);
        const usable = aliases.get(alias) === row.Id && (!principal || Boolean(principal.FechaBaja));
        if (!usable) stats.duplicateAliasesExcluded++;
        return usable;
      });
      const cost = nonNegative(row.Costo, 'producto ' + row.Id);
      const price = nonNegative(row.precio, 'producto ' + row.Id);
      const name = text(row.Descripcion);
      if (!name) throw Error('Producto sin nombre: ' + row.Id);
      const product = { _id: id('products', row.Id), businessId, dsiId: row.Id, name, barcode, alternateBarcodes,
        category, vatTreatment, price, cost,
        ...(supplier ? { supplierId: supplier._id, supplier: supplier.name } : {}),
        profitPercentage: cost > 0 ? Math.round((price - cost) * 100 / cost) : 0,
        stock: nonNegative(row.Stock, 'producto ' + row.Id),
        minimumStock: nonNegative(row.StockCritico, 'producto ' + row.Id),
        createdAt, updatedAt: createdAt };
      products.set(row.Id, product);
      for (const value of [barcode, ...alternateBarcodes]) {
        if (/^\d{1,5}$/.test(value)) advance('product_barcode', Number(value));
      }
      add('products', product);
    }

    for await (const row of rows(source, 'cajas')) {
      const openedAt = date(row.Apertura);
      const closedAt = row.Cierre ? date(row.Cierre) : undefined;
      if (!closedAt) stats.historicalShiftsWithoutClose++;
      add('cashregistersessions', { ...row, _id: id('cashregistersessions', row.Id), businessId,
        source: 'dsi', dsiId: row.Id, legacyDsi: row, operatorName: text(row.Usuario), status: 'closed',
        openingCash: nonNegative(row.AperturaCaja ?? 0, 'turno ' + row.Id), expectedCash: 0,
        actualCash: row.CierreCaja == null ? undefined : nonNegative(row.CierreCaja, 'turno ' + row.Id),
        salesCount: 0, salesTotal: 0, paymentTotals: zeroTotals, supplierPaymentTotals: zeroTotals,
        supplierPayments: [], openedAt, closedAt, createdAt: openedAt, updatedAt: closedAt ?? openedAt });
    }

    function buildItem(collection, context, line, parent, createdAt) {
      const productCode = text(line.CodArticulo);
      const historical = productByCode.get(code(productCode));
      const product = products.get(historical?.Id);
      if (!product) stats[context + 'ItemsWithoutActiveProduct']++;
      const quantity = nonNegative(line.Cantidad, 'renglón ' + line.IdMovimiento);
      if (quantity < 1 || !productCode) throw Error('Renglón sin cantidad o código: ' + line.IdMovimiento);
      return {
        _id: id(collection, line.IdMovimiento, line.Renglon), ...parent,
        productId: product?._id, productCode, productName: text(line.Descripcion) || text(historical?.Descripcion) || productCode,
        quantity, createdAt, updatedAt: createdAt,
      };
    }

    for await (const row of rows(source, 'ventas')) {
      const createdAt = date(row.Fecha, row.FechaAlta?.slice(10) || undefined);
      const _id = id('sales', row.IdMovimiento);
      if (seenSales.has(row.IdMovimiento)) throw Error('Venta duplicada: ' + row.IdMovimiento);
      seenSales.add(row.IdMovimiento);
      const customer = customers.get(row.IdEntidad);
      if (row.IdEntidad && !customer) throw Error('Cliente de venta sin mapear: ' + row.IdMovimiento);
      const customerSnapshot = customer && { id: String(customer._id), name: customer.name, email: customer.email,
        phone: customer.phone, documentType: customer.documentType, documentNumber: customer.documentNumber,
        conditionIvaReceptorId: customer.conditionIvaReceptorId, address: customer.address };
      const total = nonNegative(Math.abs(row.ImpTotal), 'venta ' + row.IdMovimiento);
      const discount = row.PorDescuento ?? 0;
      const amount = row.ImpDescuento ?? 0;
      if (discount < 0 || discount > 100 || amount < 0) stats.discountFieldsOutsideSchema++;
      const billed = /^\d{14}$/.test(text(row.CAE)) && Number(row.CAE) > 0;
      const direct = new Map();
      for (const payment of row.pagosDirectos ?? []) {
        const method = paymentNames[text(payment.Tipo)];
        if (method && !payment.Anulado && payment.Importe > 0) direct.set(method, (direct.get(method) ?? 0) + payment.Importe);
      }
      const paymentBreakdown = [...direct].map(([method, amount]) => ({ method, amount }));
      if (!direct.size) stats.salesWithoutKnownDirectTender++;
      const paymentMethod = direct.size > 1 ? 'mixed' : direct.keys().next().value;
      const receiptAllocations = [];
      for (const link of row.imputaciones ?? []) {
        const isReceipt = link.Tipo === 'P';
        if (!isReceipt && link.Tipo !== 'C') throw Error('Tipo de imputación desconocido: ' + link.Tipo);
        const referenceId = id(isReceipt ? 'receipts' : 'sales', link.IdImputacion);
        receiptAllocations.push({ referenceId, kind: isReceipt ? 'receipt' : 'credit', amount: link.Importe });
        if (isReceipt) {
          const links = allocationsByReceipt.get(link.IdImputacion) ?? [];
          links.push({ saleId: _id, amount: link.Importe });
          allocationsByReceipt.set(link.IdImputacion, links);
        } else creditLinks.add(link.IdImputacion);
      }
      accumulate(stats.sales, row.FechaBaja ? 'canceladas' : row.Tipo === 'C' ? 'créditos' : row.Letra === 'X' ? 'pedidos' : 'facturas',
        row.Signo * total);
      add('sales', { ...row, _id, businessId, source: 'dsi', customerId: customer?._id, customerSnapshot,
        status: row.FechaBaja ? 'cancelled' : 'completed', subtotal: total + Math.max(0, amount), total,
        discountPercentage: Math.min(100, Math.max(0, discount)), discountAmount: Math.max(0, amount),
        invoiceType: billed ? 'fiscal_ticket' : 'consumer_final', billingStatus: billed ? 'billed' : 'not_applicable',
        paymentMethod, paymentBreakdown, initialPayment: paymentBreakdown.reduce((sum, payment) => sum + payment.amount, 0),
        ticketStatus: 'not_requested', receiptAllocations, createdAt, updatedAt: createdAt,
      });
      for (const line of row.detalle ?? []) {
        const vatTreatment = [0, 2.5, 5, 10.5, 21, 27].includes(line.PorIva) ? line.PorIva : undefined;
        const grossUnitPrice = Math.abs(line.ImpUnitario) * (1 + (line.PorIva ?? 0) / 100);
        add('saleitems', { ...buildItem('saleitems', 'sale', line, { saleId: _id }, createdAt),
          price: nonNegative(grossUnitPrice, 'renglón de venta ' + row.IdMovimiento), vatTreatment });
      }
    }
    for (const key of creditLinks) if (!seenSales.has(key)) stats.missingSaleAllocations++;
    for await (const row of rows(source, 'recibos')) {
      const _id = id('receipts', row.IdMovimiento);
      if (seenReceipts.has(row.IdMovimiento)) throw Error('Recibo duplicado: ' + row.IdMovimiento);
      seenReceipts.add(row.IdMovimiento);
      const createdAt = date(row.Fecha, row.FechaAlta?.slice(10) || undefined);
      const customer = customers.get(row.IdEntidad);
      if (row.IdEntidad && !customer) throw Error('Cliente de recibo sin mapear: ' + row.IdMovimiento);
      if (row.FechaBaja) stats.cancelledReceipts++;
      const payments = (row.pagos ?? []).map(payment => {
        const code = text(payment.Tipo);
        accumulate(stats.receiptTenders, code, payment.Importe);
        return { code, method: paymentNames[code], amount: payment.Importe, cancelled: Boolean(payment.Anulado) };
      });
      add('receipts', { ...row, _id, businessId, source: 'dsi', dsiMovementId: row.IdMovimiento,
        customerId: customer?._id, number: text(row.Numero), total: Math.abs(row.ImpTotal),
        status: row.FechaBaja ? 'cancelled' : 'completed', payments,
        allocations: allocationsByReceipt.get(row.IdMovimiento) ?? [], createdAt, updatedAt: createdAt });
    }
    for (const key of allocationsByReceipt.keys()) if (!seenReceipts.has(key)) stats.missingSaleAllocations++;
    if (stats.missingSaleAllocations) throw Error('Imputaciones con comprobante faltante: ' + stats.missingSaleAllocations);

    const purchases = await readRows(source, 'compras');
    const orders = buildPaymentOrders(purchases, suppliers, businessId);
    for (const row of purchases) {
      const _id = id('purchases', row.IdMovimiento);
      const supplier = suppliers.get(row.IdEntidad);
      if (!supplier) throw Error('Proveedor de compra sin mapear: ' + row.IdMovimiento);
      const createdAt = date(row.Fecha, row.FechaAlta?.slice(10) || undefined);
      const total = Math.abs(row.ImpTotal);
      accumulate(stats.purchaseDocuments, row.Tipo, total);
      const { imputaciones, ...original } = row;
      add('purchases', { ...original, _id, businessId, source: 'dsi', dsiMovementId: row.IdMovimiento,
        supplier: supplier.name, supplierId: supplier._id, total,
        invoiceNumber: text(row.Numero), ...(Number(row.Numero) > 0 ? { purchaseNumber: Number(row.Numero) } : {}),
        legacyDsi: row, createdAt, updatedAt: createdAt });
      if (row.Tipo === 'P') advance('payment_order', Number(row.Numero));
      for (const line of row.detalle ?? []) {
        add('purchaseitems', { ...buildItem('purchaseitems', 'purchase', line, { purchaseId: _id }, createdAt),
          cost: nonNegative(Math.abs(line.ImpUnitario), 'renglón de compra ' + row.IdMovimiento) });
      }
    }
    for (const order of orders.records) {
      add('paymentorders', { ...order, purchaseRef: id('purchases', Number(order.purchaseId)) });
    }
    stats.paymentOrderLinks = orders.links;
    for await (const row of rows(source, 'ajustes_stock')) {
      if (row.FechaBaja || !row.LlevaStock || row.Cantidad === 0) {
        stats.stockRowsSkipped++;
        continue;
      }
      const productCode = text(row.CodArticulo);
      const product = products.get(row.IdArticulo ?? productByCode.get(code(productCode))?.Id);
      if (!product) stats.stockRowsWithoutActiveProduct++;
      const createdAt = date(row.Fecha, row.FechaAlta?.slice(10) || undefined);
      add('stockmovements', { _id: id('stockmovements', row.IdMovimiento, row.Renglon), businessId,
        productId: product?._id, productCode, originalMovementId: row.IdMovimiento, warehouseNumber: row.IdDeposito,
        reason: 'ADJUSTMENT', type: (row.Tipo === 'I') === (row.Cantidad > 0) ? 'IN' : 'OUT',
        quantity: nonNegative(Math.abs(row.Cantidad), 'ajuste de stock ' + row.IdMovimiento), createdAt, updatedAt: createdAt });
    }
    for (const [key, value] of counters) {
      add('sequencecounters', { _id: id('sequencecounters', key), businessId, key, value, ...version });
    }
    const collections = Object.fromEntries(Object.entries(plan).map(([name, [action, ...dependsOn]]) => [name, {
      action, dependsOn, currentCount: target.specs[name]?.count ?? 0, indexes: target.specs[name]?.indexes ?? [],
      ...writers.get(name)?.finish(),
    }]));
    const reconciliations = {
      categories: origin.rubros.count, customers: origin.clientes.count, suppliers: origin.proveedores.count,
      products: catalog.filter(row => !row.FechaBaja).length, cashregistersessions: origin.cajas.count,
      sales: origin.ventas.count, receipts: origin.recibos.count, purchases: origin.compras.count,
      paymentorders: orders.records.length,
      stockmovements: origin.ajustes_stock.count - stats.stockRowsSkipped,
    };
    for (const [name, expected] of Object.entries(reconciliations)) {
      if (collections[name].count !== expected) throw Error('Conteo discrepante en ' + name);
    }
    writeFileSync(path.join(directory, 'manifest.json'), EJSON.stringify({
      generatedAt: stamp, destination: target.name, businessId, origin, collections, stats,
      originOnly: Object.fromEntries(['barras_huerfanas', 'otros_comprobantes', 'transferencias_stock']
        .map(name => [name, origin[name].count])),
    }, { relaxed: true }, 2) + '\n', { mode: 0o600 });
    console.log(JSON.stringify(Object.fromEntries(Object.entries(collections).map(([name, data]) => [name, data.count ?? data.action]))));
  } finally {
    for (const writer of writers.values()) writer.finish();
  }
}

async function main() {
  const [workspace, ...rest] = process.argv.slice(2);
  if (!workspace || rest.length) throw Error('Uso: node backend/scripts/nivelacion/prepare.cjs DIRECTORIO_DEL_CORTE');
  const source = path.resolve(workspace, 'origen');
  const output = path.resolve(workspace, 'lotes');
  const [origin, target] = await Promise.all([verifySource(source), inspectTarget()]);
  await mkdir(workspace, { recursive: true, mode: 0o700 });
  const tmp = await mkdtemp(path.resolve(workspace, 'lotes-temporales-'));
  try {
    await build(source, tmp, target, origin);
    await rename(tmp, output);
    console.log('Lotes publicados en ' + output);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
