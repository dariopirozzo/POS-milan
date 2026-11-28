// Independent controls against the restored SQL database. Read-only on both ends.
const { execFileSync } = require('node:child_process');
const { join } = require('node:path');
const { mongo: { MongoClient } } = require('mongoose');
require('dotenv').config({ path: join(__dirname, '../../.env') });
const mongoUri = process.env.MONGODB_URI;
if (!mongoUri) throw Error('Configurá MONGODB_URI en backend/.env o en el entorno.');
const databaseName = new URL(mongoUri).pathname.slice(1) || 'pos-milan';

const modules = {
  proveedores: [
    ['dsi_proveedores', "Entidades WHERE Tipo='PR'", {
      fichas: [1, 'COUNT(*)'],
      bajas: [{ $cond: [{ $ifNull: ['$FechaBaja', false] }, 1, 0] }, 'COUNT(FechaBaja)'],
    }],
    ['suppliers', "Entidades WHERE Tipo='PR'", {
      fichas: [1, 'COUNT(*)'],
      bajas: [{ $cond: ['$inactive', 1, 0] }, 'COUNT(FechaBaja)'],
    }],
  ],
  compras: [
    ['dsi_compras', "Movimientos WHERE TipoMov='C'", {
      movimientos: [1, 'COUNT(*)'],
      facturas: [{ $cond: [{ $eq: ['$Tipo', 'F'] }, 1, 0] }, "SUM(CASE WHEN Tipo='F' THEN 1 ELSE 0 END)"],
      ordenesPago: [{ $cond: [{ $eq: ['$Tipo', 'P'] }, 1, 0] }, "SUM(CASE WHEN Tipo='P' THEN 1 ELSE 0 END)"],
      bajas: [{ $cond: [{ $ifNull: ['$FechaBaja', false] }, 1, 0] }, 'COUNT(FechaBaja)'],
      importe: ['$ImpTotal', 'SUM(ImpTotal)'],
      renglones: [{ $size: { $ifNull: ['$detalle', []] } }, "(SELECT COUNT(*) FROM MovimientosDetalle d JOIN Movimientos m ON m.IdMovimiento=d.IdMovimiento WHERE m.TipoMov='C')"],
      pagos: [{ $size: { $ifNull: ['$pagos', []] } }, "(SELECT COUNT(*) FROM MovimientosPagos p JOIN Movimientos m ON m.IdMovimiento=p.IdMovimiento WHERE m.TipoMov='C')"],
    }],
    ['paymentorders', "Imputaciones i JOIN Movimientos m ON m.IdMovimiento=i.IdVenta WHERE m.TipoMov='C'", {
      vinculos: [{ $ifNull: ['$dsiAllocationCount', 1] }, 'COUNT(*)'],
      importeAplicado: ['$amount', 'SUM(i.Importe)'],
    }],
  ],
  clientes: [
    ['dsi_clientes', "Entidades WHERE Tipo='CL'", {
      fichas: [1, 'COUNT(*)'],
      bajas: [{ $cond: [{ $ifNull: ['$FechaBaja', false] }, 1, 0] }, 'COUNT(FechaBaja)'],
      conCUIT: [{ $cond: [{ $ne: [{ $ifNull: ['$CUIT', ''] }, ''] }, 1, 0] }, "COUNT(NULLIF(LTRIM(RTRIM(CUIT)),''))"],
    }],
    ['customers', "Entidades WHERE Tipo='CL'", {
      fichas: [1, 'COUNT(*)'],
      bajas: [{ $cond: [{ $ifNull: ['$dsiArchivedAt', false] }, 1, 0] }, 'COUNT(FechaBaja)'],
      conDocumento: [{ $cond: [{ $ifNull: ['$documentNumber', false] }, 1, 0] }, "SUM(CASE WHEN NULLIF(LTRIM(RTRIM(CUIT)), '') IS NOT NULL OR NroDoc > 0 THEN 1 ELSE 0 END)"],
    }],
    ['sales', "Movimientos m JOIN Entidades e ON e.Id=m.IdEntidad WHERE e.Tipo='CL' AND m.TipoMov='V' AND m.Tipo IN ('F','C')", {
      ventas: [{ $cond: [{ $eq: ['$Tipo', 'F'] }, 1, 0] }, "SUM(CASE WHEN m.Tipo='F' THEN 1 ELSE 0 END)"],
      creditos: [{ $cond: [{ $eq: ['$Tipo', 'C'] }, 1, 0] }, "SUM(CASE WHEN m.Tipo='C' THEN 1 ELSE 0 END)"],
    }],
    ['dsi_recibos', "Movimientos m JOIN Entidades e ON e.Id=m.IdEntidad WHERE e.Tipo='CL' AND m.TipoMov='V' AND m.Tipo='P'", { recibos: [1, 'COUNT(*)'] }],
  ],
  productos: [
    ['dsi_productos', 'Articulos', { articulos: [1, 'COUNT(*)'], barras: [{ $size: { $ifNull: ['$barras', []] } }, '(SELECT COUNT(*) FROM ArticulosCodBarra b JOIN Articulos a ON a.Id=b.IdArticulo)'] }],
    ['dsi_barras_huerfanas', 'ArticulosCodBarra b WHERE NOT EXISTS (SELECT 1 FROM Articulos a WHERE a.Id=b.IdArticulo)', { huerfanas: [1, 'COUNT(*)'] }],
    ['products', 'Articulos WHERE FechaBaja IS NULL', { activos: [1, 'COUNT(*)'], existencias: ['$stock', 'SUM(Stock)'], precios: ['$price', 'SUM(dbo.fnPrecioVenta(CodArticulo,0,1,0,0))'] }],
  ],
  cajas: [
    ['dsi_cajas', 'Turnos', { turnos: [1, 'COUNT(*)'], abiertos: [{ $cond: [{ $ifNull: ['$Cierre', false] }, 0, 1] }, 'SUM(CASE WHEN Cierre IS NULL THEN 1 ELSE 0 END)'], aperturas: ['$AperturaCaja', 'SUM(AperturaCaja)'], cierres: ['$CierreCaja', 'SUM(CierreCaja)'] }],
  ],
  ventas: [
    ['sales', "Movimientos WHERE TipoMov='V' AND Tipo IN ('F','C')", {
      comprobantes: [1, 'COUNT(*)'],
      bajas: [{ $cond: [{ $ifNull: ['$FechaBaja', false] }, 1, 0] }, 'COUNT(FechaBaja)'],
      netoVigente: [{ $cond: [{ $ifNull: ['$FechaBaja', false] }, 0, { $multiply: ['$Signo', '$ImpTotal'] }] }, 'SUM(CASE WHEN FechaBaja IS NULL THEN Signo*ImpTotal ELSE 0 END)'],
      renglones: [{ $size: { $ifNull: ['$detalle', []] } }, "(SELECT COUNT(*) FROM MovimientosDetalle d JOIN Movimientos m ON m.IdMovimiento=d.IdMovimiento WHERE m.TipoMov='V' AND m.Tipo IN ('F','C'))"],
      imputaciones: [{ $size: { $ifNull: ['$imputaciones', []] } }, "(SELECT COUNT(*) FROM Imputaciones i JOIN Movimientos m ON m.IdMovimiento=i.IdVenta WHERE m.TipoMov='V' AND m.Tipo IN ('F','C'))"],
    }],
    ['dsi_recibos', "Movimientos WHERE TipoMov='V' AND Tipo='P'", {
      recibos: [1, 'COUNT(*)'],
      pagos: [{ $size: { $ifNull: ['$pagos', []] } }, "(SELECT COUNT(*) FROM MovimientosPagos p JOIN Movimientos m ON m.IdMovimiento=p.IdMovimiento WHERE m.TipoMov='V' AND m.Tipo='P')"],
      importePagos: [{ $sum: '$pagos.Importe' }, "(SELECT SUM(p.Importe) FROM MovimientosPagos p JOIN Movimientos m ON m.IdMovimiento=p.IdMovimiento WHERE m.TipoMov='V' AND m.Tipo='P')"],
    }],
  ],
};

async function main() {
  const [stage, target] = process.argv.slice(2);
  if (!Object.hasOwn(modules, stage) || !['--ensayo', '--destino'].includes(target)) throw Error('Uso: npm run dsi:conciliar -- productos|cajas|ventas|clientes|proveedores|compras --ensayo|--destino');
  const client = new MongoClient(mongoUri);
  try {
    await client.connect();
    const live = client.db(databaseName);
    const business = await live.collection('businesses').findOne({}, { projection: { _id: 1 } });
    const db = target === '--ensayo' ? client.db('milan-dsi-ensayo') : live;
    for (const [name, source, fields] of modules[stage]) {
      const group = { _id: null };
      const select = [];
      for (const [field, [mongo, sql]] of Object.entries(fields)) {
        group[field] = { $sum: mongo };
        select.push(sql + ' AS ' + field);
      }
      const query = 'SET NOCOUNT ON; SELECT ' + select.join(',') + ' FROM ' + source + ' FOR JSON PATH,WITHOUT_ARRAY_WRAPPER;\n';
      const expected = JSON.parse(execFileSync(join(__dirname, 'sql.sh'), { input: query, encoding: 'utf8' }));
      const match = { businessId: business._id };
      if (name === 'sales') match.source = 'dsi';
      if (name === 'paymentorders') {
        match.source = 'dsi';
        match.dsiMovementId = { $exists: true };
      }
      if (name === 'products' || name === 'customers' || name === 'suppliers') match.dsiId = { $exists: true };
      if (stage === 'clientes' && (name === 'sales' || name === 'dsi_recibos')) {
        match.IdEntidad = { $in: await db.collection('dsi_clientes').distinct('Id', { businessId: business._id }) };
      }
      const [actual] = await db.collection(name).aggregate([{ $match: match }, { $group: group }]).toArray();
      for (const field of Object.keys(fields)) {
        const value = expected[field];
        if (!Number.isFinite(value) || !Number.isFinite(actual?.[field]) || Math.abs(value - actual[field]) > 0.001) {
          throw Error(name + '.' + field + ': SQL=' + value + ' Mongo=' + actual?.[field]);
        }
        console.log(name, field, value);
      }
    }
  } finally { await client.close(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
