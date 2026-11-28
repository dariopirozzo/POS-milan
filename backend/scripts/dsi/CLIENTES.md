# Migración de clientes de DSI a POS Milan

Relevamiento del 19 de noviembre de 2026. El paquete preparado es `.local/dsi/clientes.ndjson`. Su SHA-256 y conteo están en `.local/dsi/manifest.json`. Ambos archivos quedan fuera de Git. La exportación conserva todos los campos originales de clientes y las descripciones de las referencias resueltas.

## Relevamiento

| Hallazgo | Resultado |
|---|---:|
| Clientes en `Entidades` con `Tipo='CL'` | 169 |
| Activos y dados de baja | 131 activos, 38 de baja |
| Condición frente al IVA | 153 consumidores finales, 15 responsables inscriptos, 1 monotributista |
| Documentos | 20 CUIT válidos y únicos, 149 fichas sin número utilizable |
| Datos de contacto | 168 domicilios, 169 localidades y provincias, 1 ficha con email, 1 con teléfono o celular |
| Operaciones asociadas | 1.642 ventas y notas de pedido, 6 notas de crédito y 1.465 recibos en 162 cuentas con ventas |
| Ventas sin cliente identificado | 133.964, con `IdEntidad=0` |

Las restantes 58 entidades son 53 proveedores, 2 bancos, 2 tarjetas y una caja. El filtro se aplica por el tipo de entidad. Todos los recibos imputados a ventas de clientes conservan el mismo `IdEntidad` que la venta. Siete clientes carecen de ventas asociadas en el corte y conservan su ficha.

## Mapeo

| Origen DSI | Destino |
|---|---|
| `Entidades.Id` | `customers.dsiId` e identificador estable por comercio. Vínculo con `sales.IdEntidad` para ventas y `receipts.IdEntidad` para recibos importados. |
| Nombre o razón social, email, teléfono y celular | `name`, `email`, `phone`. Si falta el teléfono se usa el celular. Ambos se preservan en la ficha original. |
| Domicilio, localidad, provincia y código postal | `address` compuesto y campos separados en la ficha DSI. |
| CUIT y NroDoc | CUIT normalizado, validado y usado como documento tipo 80. DNI tipo 96 cuando exista solo ese número. En este corte el único NroDoc positivo está en una ficha con CUIT. Los valores originales quedan en el archivo histórico. |
| IdCondIva | DSI 1429 → ARCA 1, 1431 → 5, 1432 → 6. Las etiquetas de origen quedan visibles en la ficha. |
| FechaAlta, FechaBaja y operadores | Alta y baja conservadas. La proyección usa la hora local de Argentina. Los dados de baja se pueden consultar desde Clientes y se excluyen de nuevas ventas. |
| Código, cabecera, lista de precios, condición de venta, vendedor, zona, clasificación y crédito | Se conservan en `customers.legacyDsi` y se consultan en «Ficha DSI». Los valores históricos de crédito, precio y descuento se muestran como información de origen. |
| Ventas, créditos, recibos e imputaciones | Se consultan `sales` y `receipts`, con paginación de 25. Se muestran renglones, referencias de imputación y medios de cobro cuando existen. Los contadores nativos de Milan siguen midiendo la actividad nativa. |

La ficha histórica conserva los campos técnicos y los valores sin completar. Las importaciones no unen fichas por nombre y evitan reemplazar clientes locales con el mismo documento. El historial sigue disponible para los 38 registros dados de baja.

## Paso a paso

Ejecutar desde la raíz de POS-milan con Mongo local activo. La importación de ventas DSI ya completada proporciona los comprobantes para vincular. Las dos primeras etapas ya se ejecutaron para este corte.

1. **Exportar y validar el paquete.** La exportación parcial vuelve a generar únicamente el archivo de clientes y conserva las firmas de los otros módulos. La validación comprueba el archivo, los documentos, el mapeo fiscal y que el destino tenga las ventas DSI.

   ```sh
   python3 backend/scripts/dsi/export.py clientes
   npm run dsi -- clientes --validar
   ```

2. **Ensayar y conciliar.** Se comprobó la carga en `milan-dsi-ensayo` y su reejecución con el mismo archivo. La conciliación compara los registros de SQL Server con Mongo y verifica 169 fichas, 38 bajas, 20 documentos y los tres conteos de comprobantes relacionados.

   ```sh
   npm run dsi -- clientes --ensayo
   npm run dsi:conciliar -- clientes --ensayo
   ```

3. **Respaldar y aplicar a Milan.** Este paso escribe en `milan-db`. Hacer la carga al comienzo de una ventana sin operaciones y conservar el respaldo. Una interrupción admite repetir la aplicación del mismo paquete con IDs estables y sin sobreescribir las ediciones posteriores.

   ```sh
   umask 077
   mongodump --uri='mongodb://127.0.0.1:27028/milan-db?replicaSet=milanLocal' --gzip --archive=".local/milan-antes-clientes-$(date +%Y%m%d-%H%M%S).gz"
   npm run dsi -- clientes --aplicar
   npm run dsi:conciliar -- clientes --destino
   ```

4. **Comprobar la pantalla.** Entrar en Clientes y abrir «Ficha DSI» en un activo y un dado de baja. Revisar dirección, datos fiscales, Comprobantes, Recibos y el cambio de página. Verificar que el dado de baja no esté disponible para una venta nueva.
