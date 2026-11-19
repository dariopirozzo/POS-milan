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
- `AFIPSDK_ACCESS_TOKEN` (required to emitir tickets fiscales con Afip SDK)

Recommended local values:

```bash
PORT=4000
CORS_ORIGIN=http://localhost:3002
```

## AFIP SDK / ARCA

La facturacion fiscal ya esta integrada en ventas y ahora tambien tiene un endpoint de validacion para emitir un comprobante de prueba desde configuracion.

Datos oficiales usados para homologacion:

- CUIT de desarrollo por defecto: `20-40937847-2` (`20409378472`)
- Factura C: `CbteTipo=11`
- Punto de venta por defecto: `PtoVta=1`
- Consumidor final: `DocTipo=99`, `DocNro=0`

Configuracion recomendada:

```bash
AFIPSDK_ACCESS_TOKEN=<token de https://app.afipsdk.com/>
AFIPSDK_CUIT=20409378472
AFIPSDK_CERT_PATH=/absolute/path/to/cert.pem
AFIPSDK_KEY_PATH=/absolute/path/to/key.pem
AFIPSDK_POS_NUMBER=1
AFIPSDK_VOUCHER_TYPE=11
AFIPSDK_PRODUCTION=false
```

También podés configurar `AFIPSDK_CERT` y `AFIPSDK_KEY` directamente con el contenido PEM. Si los guardás en variables de entorno, los saltos de línea pueden ir como `\n`.

Para generar y guardar el certificado de homologación desde Afip SDK:

```bash
npm run afip:create-cert
```

Para producción, usar:

```bash
npm run afip:create-cert -- --production
```

El script guarda los PEM en `.secrets/afipsdk` y actualiza `.env` con `AFIPSDK_CERT_PATH` y `AFIPSDK_KEY_PATH`.

Después de crear el certificado, autorizar Factura Electrónica (`wsfe`) para ese certificado:

```bash
npm run afip:authorize-ws
```

Flujo:

- `POST /sales` con `invoiceType=fiscal_ticket` emite el comprobante real de la venta.
- `POST /settings/business/arca/test-ticket` emite un ticket de prueba autenticado sin crear ventas ni movimientos de stock.

Referencia oficial:

- [Factura C](https://docs.afipsdk.com/siguientes-pasos/web-services/factura-electronica/factura-c)
- [Ir a producción](https://docs.afipsdk.com/siguientes-pasos/ir-a-produccion)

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
