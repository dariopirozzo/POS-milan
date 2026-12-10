# POS-Milan Backend

Para levantar todo en local, seguí el [README del monorepo](../README.md).

Backend para una tienda unica compartida entre todos los usuarios.

## Stack

- Node.js + Express
- TypeScript
- MongoDB + Mongoose
- JWT auth
- Zod validation

## Run

```bash
npm install
npm run dev
```

## Environment

The project includes `.env` preconfigured with your Atlas URI.

Required vars:

- `PORT`
- `MONGODB_URI`
- `JWT_SECRET`
- `JWT_EXPIRES_IN`
- `CORS_ORIGIN` (comma-separated allowed origins)
- `DEVELOPER_MESSAGES_API_KEY` (required only if you want to publish developer messages)

Recommended local values:

```bash
PORT=4000
CORS_ORIGIN=http://localhost:3002
```

## Rankings de Inicio

Los rankings se guardan por negocio en `dashboardrankings` y se recalculan en
segundo plano cuando se consulta el panel y la versión guardada tiene más de cinco
minutos. El panel consulta periódicamente, por lo que ventas, cambios de producto
e importaciones se reflejan en la siguiente actualización. Durante el primer
cálculo se indica que el ranking está en preparación; si falla una actualización,
se conserva la versión anterior y se informa el error. El cálculo excluye notas
de crédito. Los demás indicadores se cargan independientemente.

## Facturación directa con ARCA

El backend usa `@arcasdk/core` para conectarse a WSAA y WSFEv1. Los tickets
temporales de WSAA se cifran en la base del backend con `CONFIG_ENCRYPTION_KEY`
(o `JWT_SECRET` como alternativa). Conservá la misma clave entre réplicas y deploys.

1. Generá un CSR para el ambiente correspondiente con
   `npm run arca:create-csr -- homologation <CUIT-sin-guiones> "<razón social>"`.
   Se guarda en `.secrets/arca/homologation/request.csr`. Para producción,
   reemplazá `homologation` por `production` para generar un par separado.
2. El titular o representante obtiene el certificado y autoriza `wsfe`.
   En homologación usa WSASS. En producción usa **Administrador de Certificados
   Digitales** y **Administrador de Relaciones de Clave Fiscal**. Compartí el CSR
   y recibí el certificado emitido. La clave privada queda en el backend.
   [Certificados y autorización en ARCA](https://www.arca.gob.ar/ws/documentacion/wsaa.asp)
3. Configurá `ARCA_ENVIRONMENT`, `ARCA_CUIT`, `ARCA_ISSUER_NAME`, `ARCA_ISSUER_VAT`
   (`ri` o `monotributo`) y los PEM. Los puntos de Web Services son
   `ARCA_POS_NUMBER=7` para Caja y `ARCA_CUSTOMERS_POS_NUMBER=12` para Clientes
   en ambos ambientes. Cada punto lleva su propia numeración por tipo de comprobante.
   En local podés usar `ARCA_CERT_PATH` y `ARCA_KEY_PATH`. En Railway configurá
   `ARCA_CERT` y `ARCA_KEY` como secretos por ambiente. El script de deploy omite
   las variables fiscales al sincronizar el archivo local.
4. En **Ajustes → Datos fiscales e integración ARCA**, verificá la conexión y el
   ambos puntos. Un administrador puede emitir un comprobante de $100 por Caja
   en homologación.
   Para una venta fiscal en producción, primero confirmá el CUIT en Ajustes, la
   modalidad de factura A habilitada (por ejemplo, `ARCA_INVOICE_A_TYPE=1` para A
   ordinaria), los datos del ticket y el corte con el sistema anterior. Después
   habilitá la emisión con `ARCA_ALLOW_PRODUCTION_EMISSION=true`. Conciliá cualquier
   venta pendiente del sistema anterior antes de reenviarla.

La tasa general del negocio se aplica a los artículos sin un tratamiento
específico. El catálogo permite distinguir una alícuota de 0%, exento y no
gravado. Revisá estas categorías con el contador antes de activarlo en producción.

Para correr la prueba de emisión y conciliación con respuestas simuladas,
ejecutá `npm run test:arca` con MongoDB local activo. La prueba crea una base
temporal y elimina esa base al finalizar.

Los reintentos consultan el número guardado. Una respuesta ambigua conserva el
intento pendiente y bloquea otros envíos en esa serie. Para reimprimir, usá el
comprobante guardado en la venta. Las consultas, los reintentos y los índices de
numeración requieren el mismo MongoDB para todas las réplicas de un ambiente.

## Deploy to Railway

1. Push this repo to GitHub.
2. In Railway: `New Project -> Deploy from GitHub repo`.
3. Railway will use `railway.json`:
   - build: `npm run build`
   - start: `npm run start`
   - healthcheck: `/health`
4. Set these Railway variables:
   - `NODE_ENV=production`
   - `MONGODB_URI=...`
   - `JWT_SECRET=...`
   - `JWT_EXPIRES_IN=7d`
   - `CORS_ORIGIN=https://<your-frontend-domain>`
5. In MongoDB Atlas, allow Railway egress (or `0.0.0.0/0`) for network access.

## Deploy from Console

This repo also supports Railway deploys directly from the terminal.

Useful commands:

- `yarn railway:login` starts browserless Railway login
- `yarn deploy` runs login/link checks, syncs `.env` variables, builds, and deploys with `railway up`
- `yarn deploy --dry-run` shows what would be deployed
- `yarn deploy --project <project-id-or-name>` links to an existing Railway project and deploys
- `yarn deploy --project-name pos-milan-backend` creates a new Railway project if this folder is not linked yet
- `yarn railway:domain` generates or shows the public Railway domain for the linked service

Notes:

- `PORT` is not synced to Railway
- `NODE_ENV` is forced to `production`
- `CORS_ORIGIN` is skipped automatically if your local `.env` only has localhost origins

## Main Endpoints

### Auth

- `POST /auth/login`

User creation is intentionally not exposed as a public HTTP route in this app. If you need local bootstrap flows, add them manually only in your local environment.

### Products

- `GET /products?page=1&limit=10`
- `POST /products`
- `PUT /products/:id`
- `DELETE /products/:id`

### Sales

- `POST /sales`

### Purchases

- `POST /purchases`

### Analytics

- `GET /analytics/top-products`
- `GET /analytics/sales-today`
- `GET /analytics/sales-month`
- `GET /analytics/sales-by-day`
- `GET /analytics/profit-products`

### Notifications

- `GET /notifications`
- `POST /notifications/developer-messages` with `x-developer-key`

### Settings

- `GET /settings`
- `PUT /settings/profile`
- `PUT /settings/password`
- `PUT /settings/business`
- `POST /settings/business/arca/test-ticket`

Extra:

- `GET /analytics/sales-forecast`
- `GET /analytics/price-recommendations`
- `GET /analytics/alerts`
