# Nivelación de POS Milan con el corte del 4 de diciembre de 2026

La fuente es `DSIMarket_Revision`, restaurada de `DSIMarket.bak`. SQL Server registró el fin del respaldo a las 20:44:15, hora de Buenos Aires. El SHA-256 del respaldo es `270c31d238bb66d2d5780df00fa10cf409e422e2ca992fedbddaa5175bd16fdb`. El destino relevado es `pos-milan` en MongoDB Atlas. Se leyó su inventario y sus índices durante la preparación.

## Lote y destino por colección

Los archivos de datos están en `.local/nivelacion-2026-12-04/lotes`, en Extended JSON por línea. El manifiesto registra dependencias, conteos, índices y SHA-256 de cada lote. La preparación lee Atlas. La carga de ensayo escribe exclusivamente en el contenedor local `milan-nivelacion-ensayo`. El usuario real y las credenciales quedan fuera de los archivos.

| Colección | Documentos en Atlas al relevar | Lote preparado | Regla de migración |
| --- | ---: | ---: | --- |
| `users` | 1 | Conservar | Mantener usuario, credenciales, rol y vínculo al comercio |
| `businesses` | 1 | Conservar configuración | Mantener el comercio referenciado y su configuración fiscal |
| `categories` | 29 | 29 | Rubros con estado y código |
| `suppliers` | 53 | 53 | Proveedores, datos de contacto y bajas |
| `customers` | 169 | 169 | Clientes, documento, condición fiscal, perfil y bajas |
| `products` | 8.426 | 8.487 | Artículos vigentes con precio de venta DSI, costo, IVA, proveedor, stock y códigos |
| `cashregistersessions` | 1.043 | 1.057 | Turnos históricos con aperturas y cierres reales |
| `sales` | 135.617 | 137.212 | Notas de pedido, facturas y notas de crédito, incluidas bajas, CAE e imputaciones |
| `saleitems` | 3 | 366.585 | Renglones con precio unitario con IVA, cantidad, referencia al producto cuando está vigente y descripción original |
| `receipts` | 135.429 | 137.027 | Recibos con medios originales, bajas e imputaciones a ventas |
| `purchases` | 1.016 | 1.064 | 546 facturas, 517 comprobantes de pago y una orden de compra anulada |
| `purchaseitems` | 0 | 11.758 | Detalle de compra con cantidad, costo y referencia al comprobante |
| `paymentorders` | 492 | 516 | Imputaciones de pagos a facturas con vínculo al documento nativo |
| `stockmovements` | 3 | 71.841 | Ajustes con impacto en inventario, incluidos ajustes históricos de artículos retirados |
| `sequencecounters` | 1 | 3 | Mantener el piso de tickets ya emitidos y establecer los pisos de códigos internos y órdenes de pago |
| `purchasedrafts` | 0 | 0 | Vaciar borradores |
| `purchaseorderdrafts` | 2 | 0 | Vaciar borradores |
| `arcaattempts` | 0 | 0 | Vaciar intentos técnicos |
| `arca_access_tickets` | 1 | 0 | Regenerar caché de autenticación fiscal en operación |
| `arca_ticket_locks` | 0 | 0 | Regenerar bloqueos técnicos en operación |
| `systemnotifications` | 1 | 0 | Regenerar avisos en operación |
| `notificationdismissals` | 0 | 0 | Vaciar estado de avisos |
| `developermessages` | 0 | 0 | Vaciar mensajes |

Los 41.541 renglones de venta y 49 de compra que apuntan a artículos retirados conservan código y descripción sin incorporarlos al catálogo operativo. Los ajustes sin artículo vigente conservan el código y el identificador de movimiento original. El stock actual procede del corte de los artículos. La importación de movimientos, ventas y compras no recalcula ese saldo. Los dos turnos sin cierre conservan esa condición en el historial y no abren una caja operativa.

La compatibilidad con el código actual requiere campos de origen en los documentos históricos, incluidos `source` y las claves de comprobantes. Las pantallas existentes los usan para mostrar notas de crédito, cobros, anulaciones y cierres históricos. Las colecciones son las mismas que utiliza POS Milan. Eliminar también las ramas y etiquetas de origen implica cambiar las pantallas y servicios que todavía leen esos campos.

## Registros reservados para conciliación

- Nueve remitos, un presupuesto y un ajuste de débito están en `origen/otros_comprobantes.ndjson`. Quedan pendientes de una regla funcional antes de incorporarlos a los módulos del POS. El ajuste de débito es de ARS 42.389 y queda fuera del total de ventas conciliado.
- Una transferencia entre depósitos queda en `origen/transferencias_stock.ndjson`. El modelo de stock de Milan registra cantidades de producto y el lote conserva el saldo consolidado.
- 43 barras sin artículo permanecen en `origen/barras_huerfanas.ndjson`. Se excluyeron 44 asignaciones de alias ambiguas entre artículos vigentes para evitar que un escaneo seleccione otro artículo.
- Dos renglones de ajustes sin impacto en stock quedaron en la extracción SQL. Los cobros genéricos con tarjeta, bonificaciones, resúmenes y compensaciones conservan el código original sin asignarles un medio de pago distinto.

## Preparación y ensayo por colección

Ejecutar desde la raíz del repositorio. Preparar siempre en un directorio nuevo para conservar el corte anterior. Reutilizar el SQL Server local restaurado y el contenedor Mongo local separado.

```sh
export DSI_EXPORT_DIR=.local/nivelacion-2026-12-04/origen
python3 backend/scripts/dsi/export.py
python3 backend/scripts/dsi/export.py rubros articulos_fiscales ajustes_stock otros_comprobantes transferencias_stock
node backend/scripts/nivelacion/prepare.cjs .local/nivelacion-2026-12-04

docker run -d --name milan-nivelacion-ensayo --network bridge -p 127.0.0.1::27017 mongo:6.0
node backend/scripts/nivelacion/rehearse.cjs .local/nivelacion-2026-12-04 --todo
```

Para repetir una colección ya ensayada, pasar su nombre en lugar de `--todo`. El cargador comprueba las dependencias, verifica el SHA-256, usa el mismo `_id` al repetir una carga y conserva los índices. Para comprobar el conjunto cargado, usar `--verificar`.

## Conciliación del corte y paso a Atlas

SQL Server devuelve 136.971 comprobantes vigentes de venta y crédito y un neto de ARS 1.698.741.803,98. Las 546 facturas de compra suman ARS 7.845.490.966,96. Los recibos conservan 138.017 líneas por ARS 1.721.733.492,69, incluida la información original de anulación. El inventario activo suma 31.548 unidades y la suma de precios vigentes es ARS 138.926.147.

El ensayo cargó las 23 colecciones, verificó 12 relaciones entre colecciones y reprodujo los importes de ventas, facturas de compra y cobros. La API de Milan respondió con el catálogo, el historial y el detalle de ventas, el historial de caja y una compra con su orden de pago.

La aplicación a Atlas requiere un corte sin escrituras, un respaldo restaurable de la base actual y validar en el destino el usuario, las colecciones, los índices y los saldos antes de reabrir el POS. Las operaciones registradas solo en el Mongo actual se retirarán al aplicar el reemplazo solicitado. Antes del corte también hay que invalidar la revisión de códigos de barras en la configuración del comercio para que las terminales recuperen el catálogo nuevo. El ensayo utiliza una ficha de comercio local y no prueba el acceso con las credenciales reales ni emite comprobantes fiscales.
