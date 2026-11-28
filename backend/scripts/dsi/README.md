# Migración de DSI Market a POS Milan

Corte relevado el 19 de noviembre de 2026. La fuente es la copia restaurada `DSIMarket_Revision.dbo` del contenedor local `dsi-sql-revision`, accesible desde DBeaver. El destino de producción es la base `pos-milan` en MongoDB Atlas, configurada mediante `MONGODB_URI` en `backend/.env` o en el entorno de ejecución.

## Inventario del corte

| Módulo | Origen | Destino | Resultado |
|---|---|---|---|
| Catálogo | Articulos, ArticulosPrecio, ArticulosStock, ArticulosCodBarra, TablasDetalle | products, categories | 10.395 artículos de origen, 8.426 vigentes |
| Caja | Turnos | cashregistersessions | 1.042 aperturas, 1.040 cierres, 2 sin cierre |
| Ventas | Movimientos V/F y V/C, Comprobantes, MovimientosDetalle | sales (source=dsi) | 135.606 ventas y notas de pedido, 8 notas de crédito y 362.243 renglones |
| Cobros | Imputaciones, Movimientos V/P, MovimientosPagos, Tesoreria | sales.imputaciones y receipts | 135.291 imputaciones, 135.429 recibos y 136.400 líneas de pago |
| Proveedores | Entidades con Tipo PR | suppliers | 53 proveedores, 6 de baja |
| Compras | Movimientos C, MovimientosDetalle, Imputaciones, MovimientosPagos | purchases | 522 facturas, 493 órdenes de pago y una orden de compra anulada |

**Productos.** El catálogo operativo recibe los artículos vigentes con su nombre, rubro, costo, stock, mínimo y precio de venta calculado por la función original `dbo.fnPrecioVenta(CodArticulo,0,1,0,0)`. En este corte la lista predeterminada es 118. La columna PrecioFinal es un indicador y las filas de lista pueden expresar márgenes. El historial de ventas conserva las descripciones originales de los artículos vendidos.

**Categorías.** `npm run recover` carga los rubros desde SQL Server junto con el catálogo. El comando independiente `node backend/scripts/dsi/migrate-categories.cjs` permite previsualizar y agregar `--aplicar` para escribir en la base configurada por `MONGODB_URI`. Conserva el ID DSI, código, nombre y estado de baja, y normaliza espacios finales en las categorías de productos. Los formularios consultan `GET /products/categories` y ofrecen los rubros vigentes. El filtro incluye también rubros históricos. `products.category` conserva el nombre del rubro, mientras `categories.dsiId` mantiene la trazabilidad de origen. La API valida las categorías nuevas contra ese catálogo por negocio.

**Gestión posterior de categorías.** Antes de habilitar las altas locales, ejecutar desde `backend` el comando `npx tsx scripts/upgrade-category-indexes.ts` con `MONGODB_URI` del destino. Se aplicó en la base local. Este cambio permite varias categorías sin ID DSI y asegura nombres únicos por negocio, ignorando mayúsculas. Desde Productos → Categorías se crean, renombran, desactivan y reactivan. Las nuevas categorías tienen ID Mongo propio y no requieren ID DSI ni código de origen. Los cambios de nombre actualizan las asignaciones en productos mediante una transacción. El importador de categorías conserva las ediciones locales cuando se vuelve a ejecutar.

**Lectura de códigos.** CodArticulo es el código principal. Las barras adicionales conservan los ceros iniciales. Hay 4.030 asociaciones válidas y 43 filas sin artículo. Entre artículos activos hay 43 códigos normalizados compartidos. El lector reconoce cada código principal y los alias con dueño único. Cuando un alias coincide con el principal de otro artículo, el lector selecciona al dueño del principal. Los alias ambiguos y los huérfanos quedan disponibles para revisión en `.local/dsi/incidencias.json`.

**Ventas.** El período va del 09/12/2022 al 18/11/2026. Se conservan 101.154 notas de pedido X y 34.452 facturas A/B/C en `sales` junto con las ventas nuevas de Milan. Los registros DSI se marcan con `source='dsi'` y conservan los campos originales de SQL para representar notas de crédito, bajas, imputaciones, medios de pago y CAE sin ejecutar facturación ni movimientos de stock. Hay 241 bajas por $19.885.478,76. Las ventas vigentes suman $1.659.715.393,43 y los créditos $5.891.614,35. El neto del corte es $1.653.823.779,08. Todas las ventas tienen detalle y sus códigos se encontraron en el catálogo histórico.

**Cobros.** Cada imputación lleva el ID del documento relacionado y el importe aplicado. Hay 135.283 vínculos a recibos y 8 a créditos. Los recibos guardan los medios DSI y sus importes, incluidos pagos divididos. El total de líneas de cobro es $1.676.815.467,79 y se concilia por separado. Hay 78 ventas vigentes sin imputación registrada. Compras, movimientos de stock, remitos y presupuestos quedan fuera del total vendido.

**Caja.** Se conservan operador original, fechas e importes de apertura y cierre. Las aperturas suman $49.383.864,00 y los cierres $401.807.121,00. DSI no aporta una clave de turno en cada venta. La migración mantiene ambos historiales independientes y registra las fechas en hora local de origen. Los dos turnos incompletos se muestran como abiertos en DSI y no abren la caja operativa de Milan.

**Proveedores y compras.** En DSI, `Entidades.Tipo='CL'` identifica clientes y `Tipo='PR'` proveedores; no se mezclan las fichas. Los campos originales de las 53 fichas se guardan dentro de `suppliers.legacyDsi`. Los 1.016 movimientos de compras, 10.724 renglones y 496 medios de pago se conservan en `purchases` junto a las compras nuevas. La importación convierte los 492 vínculos de DSI en órdenes en `paymentorders`, asociadas por `purchaseId`. Son de solo lectura y no generan stock, cambios de costo ni pagos en Milan. Desde una compra puede generarse una orden documental por su importe total, guardada por separado y visible en el detalle del proveedor; no registra un pago efectivo. Para facturas DSI con órdenes vigentes imputadas se muestra la orden histórica en lugar de crear otra. La aplicación opera con las colecciones unificadas y no necesita DSI para funcionar. Las compras nuevas registradas en Milan suman unidades al stock y guardan el costo unitario y la ganancia. El precio de venta se recalcula cuando cambia el costo o el porcentaje de ganancia aplicable.

## Archivos y ejecución

Ejecutar desde la raíz de POS-milan. Los archivos NDJSON, el manifiesto SHA-256 y las incidencias están en `.local/dsi/`, excluidos de Git. Los paquetes sirven para aplicar la migración con SQL Server desconectado. Para extraer nuevamente o comparar directamente ambos motores, arrancar la copia restaurada en Docker. Si se regenera el corte, mantener la copia sin escrituras durante toda la exportación.

Antes de una carga manual por módulos, guardar una copia del destino. Hacer la carga y la conciliación inicial con el POS sin operaciones concurrentes. Para la recuperación inicial completa, usar el comando documentado abajo; este crea el respaldo automáticamente.

```sh
cd ~/Desktop/POS-milan
npm run db:start
mongodump --uri='mongodb://127.0.0.1:27028/milan-db?replicaSet=milanLocal' --gzip --archive=".local/milan-antes-dsi-$(date +%Y%m%d-%H%M%S).gz"
```

## Recuperación inicial en un solo comando

Con la copia `.bak` ya restaurada y disponible como `DSIMarket_Revision` en SQL Server, `npm run recover` realiza la carga inicial completa. Usa `MONGODB_URI` de `backend/.env` (o la variable exportada en el entorno), por lo que puede apuntar a Mongo local o al clúster de despliegue. Primero vuelve a exportar los datos, valida todos los módulos y categorías, crea un respaldo comprimido en `.local/dsi/backups/`, vacía las colecciones de la base destino y luego importa productos, caja, ventas/cobros, clientes, proveedores, compras y categorías. La copia restaurada debe estar estable y sin escrituras durante la exportación.

El comando preserva las colecciones `businesses` y `users` para mantener el comercio y el acceso administrativo de Milan. El resto de las colecciones de la base indicada se limpia antes de importar; esto incluye datos dummy y cualquier operación local existente. Al final consolida los datos en las colecciones estándar y elimina todas las colecciones `dsi_*`. No uses el comando sobre otra base ni mientras el POS recibe operaciones. `.local/` está excluido de Git; conserva el respaldo fuera de la máquina antes de desplegar.

```sh
# Preflight sin modificar Mongo
npm run recover -- --validar

# Respalda, limpia e importa la copia DSI
npm run recover
```

Si se interrumpe después de limpiar Mongo, vuelve a ejecutar `npm run recover`: el respaldo permanece en `.local/dsi/backups/` y la importación es repetible. La consolidación guarda un segundo respaldo antes de retirar las colecciones de staging. Verifica los conteos de origen y destino antes de borrar.

1. **Productos.** Verificar stock, costo, precio y lectura de un código principal y un alternativo en Punto de venta.

```sh
npm run dsi -- productos --validar
npm run dsi -- productos --aplicar
npm run dsi:conciliar -- productos --destino
```

2. **Caja.** Consultar el panel «Historial DSI · Aperturas y cierres» en Gestión de caja. Contrastar un turno cerrado y los dos turnos pendientes con DBeaver.

```sh
npm run dsi -- cajas --validar
npm run dsi -- cajas --aplicar
npm run dsi:conciliar -- cajas --destino
```

3. **Ventas y recibos.** Ambos se importan en la misma etapa. Consultar «Historial DSI · Ventas» en Historial de ventas y desplegar el comprobante para leer sus líneas e imputaciones. Los documentos importados son consultables y de solo lectura. Los indicadores de actividad nativa de Milan siguen contando operaciones de Milan. El historial importado no dispara facturación, movimientos de stock ni cobros.

```sh
npm run dsi -- ventas --validar
npm run dsi -- ventas --aplicar
npm run dsi:conciliar -- ventas --destino
```

4. **Proveedores y compras.** Exportar ambos paquetes, ensayar primero en una base de ensayo y verificar la conciliación. Importar proveedores antes de compras. Antes de aplicar al destino, respaldarlo y evitar operaciones concurrentes durante el respaldo y la importación.

```sh
python3 backend/scripts/dsi/export.py proveedores compras
npm run dsi -- proveedores --ensayo
npm run dsi:conciliar -- proveedores --ensayo
npm run dsi -- compras --ensayo
npm run dsi:conciliar -- compras --ensayo
npm run dsi -- proveedores --validar
npm run dsi -- proveedores --aplicar
npm run dsi:conciliar -- proveedores --destino
npm run dsi -- compras --validar
npm run dsi -- compras --aplicar
npm run dsi:conciliar -- compras --destino
```

En la aplicación, «Proveedores» permite editar fichas y marcar bajas; «Compras» permite registrar compras nuevas y consultar todos los comprobantes juntos, ordenados por fecha. «Ventas» está en `/sales`.

**Ensayo y reanudación.** Sustituir `--aplicar` y `--destino` por `--ensayo` para trabajar en la base de ensayo. Cada módulo verifica el manifiesto, usa IDs estables por comercio y fila, y comprueba el conteo antes de marcar la etapa completa. Una interrupción permite repetir el mismo comando con el mismo paquete. Los productos ya insertados conservan sus ediciones. La conciliación de stock y precios con DSI corresponde al instante de la carga, antes de operar. Una firma distinta requiere revisar las diferencias del nuevo corte.

**Nueva extracción.** `npm run dsi:exportar` regenera los paquetes y el informe de incidencias desde la copia restaurada. El script comprueba los conteos de SQL antes de publicar los archivos. Para restaurar el estado previo a una carga, conservar el respaldo y evaluar cualquier operación de Milan registrada después del corte antes de reemplazar datos.
