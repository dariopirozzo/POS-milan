# Pedidos a proveedores

La sección **Pedidos** (`/purchase-orders`) arma un pedido sobre el archivo `.xlsx` del proveedor. El empleado sube el archivo, carga cantidades y descarga el mismo libro con sus cantidades. El pedido es independiente de las compras: no registra una compra, no cambia costos ni mueve stock, y los artículos no se buscan en el catálogo del POS.

## Cómo funciona

- **Backend**: `backend/src/services/purchase-orders/`
  - `xlsx.ts` lee el libro y lo exporta con una edición localizada: solo se reescriben las hojas con celdas modificadas y `xl/workbook.xml` (`fullCalcOnLoad="1"` para que Excel recalcule al abrir). Estilos, imágenes, configuración de impresión, miniatura y `calcChain` se copian byte a byte.
  - `templates/` tiene un mapeo versionado por formato.
  - `purchase-orders.service.ts` guarda el borrador (`PurchaseOrderDraft`), con el original inmutable, el nombre de descarga y la versión del mapeo. Todas las consultas filtran por `businessId`.
- **Frontend**: `frontend/app/purchase-orders/` y `frontend/components/purchase-orders/order-editor.tsx`. Los importes se calculan en `frontend/lib/purchase-orders/summary.ts` a partir de los renglones seleccionados, no de los totales del proveedor.
- Cada renglón se identifica por su ubicación (`hoja!celda de cantidad`, por ejemplo `2!J3`), porque los códigos se repiten. La UI envía solo ese id y la cantidad; el backend resuelve la celda a partir del original y del mapeo.

## Formatos soportados (versión 1)

| Id | Reconocimiento | Cantidad | Precio |
| --- | --- | --- | --- |
| `doc-lista-simple` | Hoja 1 con encabezado `Codigo / Descripcion / Precio / Cantidad` | D | C. Una fila sin precio es título, salvo que ya traiga cantidad o un texto en el precio |
| `ehm-representaciones` | Dos hojas con `Codigo / Pedido / Descripcion / P. Final / Total / P. Sugerido` y una hoja con `Codigo Art-Tono … CODIGO / DESCRIPCION / PEDIDO` | B, y J para los esmaltes Cuvage | D (P. Final). El P. Sugerido es solo referencia |
| `biobellus-mayorista` | Encabezado `CANTIDAD / Codigo / Nombre Articulo / Unid x bulto` | A | Pendiente: se muestran las tarifas como referencia |
| `ll-listas-por-proveedor` | Bloques con `CODIGO … OFERTA / U/B / CTDO.` | B | F (precio común, provisorio si hay oferta) |
| `cannon-np` | Hoja visible `NP` de Fragancias Cannon, con líneas regulares y premium | B, D, F y H | La nota de pedido no incluye precios |

La nota de Fragancias Cannon permite completar los datos del cliente, entrega, pago y observaciones en la hoja `NP`. La unidad de pedido queda por confirmar. Los importes, números de factura y datos de cobranza anterior se conservan tal como vienen en el archivo.

Si el archivo no coincide con un único formato, o falta un bloque que el formato necesita, la API responde 422 con «Plantilla pendiente de revisión» y no crea el pedido.

## Decisiones comerciales pendientes

Están marcadas en el código y se muestran al empleado en «Reglas de esta plantilla». Mientras sigan abiertas, esos renglones no tienen precio definitivo y el total se muestra como parcial.

- **Biobellus**: tarifa a aplicar y si la cantidad son unidades o bultos. Se resuelven en `decisions` de `templates/biobellus.ts` (`tariffColumn`, `quantityUnit`).
- **Esmaltes Cuvage (EHM)**: la lista no informa su precio. Se resuelve con `CUVAGE_PRICE` en `templates/ehm.ts`.
- **LL1312**: cuándo corresponde el precio de oferta. Hoy se valoriza a precio común y se muestra el importe a oferta como referencia. Se resuelve en `templates/ll1312.ts`.

## Agregar un formato

1. Crear `backend/src/services/purchase-orders/templates/<formato>.ts` que exporte un `TemplateMapping` (`id`, `version`, `label`, `detect`, `parse`):
   - `detect` usa solo señales estructurales (encabezados, bloques, disposición de columnas). No uses el nombre del archivo, fechas ni cantidades fijas de filas. Devolvé `partial` si ves parte del formato pero falta un bloque necesario.
   - `parse` devuelve los renglones (`OrderRow`). Cada uno lleva `id` único con hoja y celda de cantidad, `cell`, y `price` / `priceStatus` (`known`, `provisional` o `pending`). Nunca uses precio 0 para un artículo sin precio. Usá `readQuantity` para leer la cantidad existente y excluí las filas cuya celda de pedido tiene una fórmula.
   - Si el proveedor pide completar datos del encabezado, devolvé `headerFields` con la celda donde se escriben.
2. Registrarlo en `TEMPLATES` de `templates/index.ts`.
3. Sumar un fixture pequeño en `backend/tests/helpers/xlsx-fixture.ts` y casos en `backend/tests/purchase-orders.test.ts` (lectura, edición y descarga). No incluyas listas comerciales completas.
4. No cambies la pantalla ni el flujo de descarga: se reutilizan.

Si un cambio de mapeo mueve celdas o ids de un formato ya publicado, registrá una `version` nueva y dejá registrada la anterior: los borradores guardados se reabren con la versión con la que se crearon.

## Pruebas

```sh
npm --prefix backend run test:purchase-orders   # requiere MongoDB local (npm run db:start)
cd backend && npx tsx --test ../frontend/tests/purchase-order-summary.test.ts
```

Las pruebas automáticas verifican la estructura del paquete, las celdas modificadas y que las fórmulas queden intactas. No reemplazan abrir el archivo en Excel de escritorio: Excel recalcula las fórmulas al abrir, pero una vista previa que no recalcula puede mostrar los resultados anteriores del proveedor.
