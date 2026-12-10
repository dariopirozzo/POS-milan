# POS-Milan Frontend

Para levantar todo en local, seguí el [README del monorepo](../README.md).

Modern SaaS frontend for a cloud POS and business management platform for small stores.

## Stack

- Next.js (App Router)
- React + TypeScript
- TailwindCSS
- shadcn-style UI components
- React Query
- Zustand
- Chart.js
- PWA support

## Setup

1. Install dependencies:

```bash
npm install
```

2. Configure environment variables:

```bash
cp .env.example .env.local
```

Set the real backend URL:

```bash
# Real backend on your machine
NEXT_PUBLIC_API_URL=http://localhost:4001

# Optional: only for external websocket backend
NEXT_PUBLIC_WS_URL=
```

3. Start development server:

```bash
npm run dev
```

To run frontend + backend together from this repo:

```bash
npm run dev:stack
```

4. Open [http://localhost:3002](http://localhost:3002)

## Local Full Stack

This frontend now supports the real Express backend in `../backend`.

Recommended local setup:

1. Backend on `http://localhost:4001`
2. Frontend on `http://localhost:3002`
3. Create an account in `/login`
4. Plug in your USB barcode scanner
5. Open `/pos`

USB scanners are handled as keyboard-wedge readers. The POS barcode field auto-focuses on desktop so most scanners can be plugged in and used immediately.

## API client organization

All API calls live in [`/lib/api`](./lib/api):

- `GET /products`
- `POST /sales`
- dashboard analytics composed from:
  - `GET /analytics/sales-today`
  - `GET /analytics/sales-month`
  - `GET /analytics/top-products`
- `GET /analytics/sales-by-day`
- `GET /analytics/profit-products`
- plus purchases and cash-register endpoints.

La lista de productos solicita al servidor solo la página visible y envía la
búsqueda y la categoría como filtros. El catálogo completo se sincroniza por
separado en segundo plano para el POS y el uso sin conexión. Si la lista recurre
a la copia local, muestra un aviso y pagina esa copia.

## Scanner + OCR

- POS now uses USB keyboard-wedge scanners and manual barcode input.
- Mobile/camera barcode scanning was removed from the POS flow.
- Purchases OCR runs on-device with `tesseract.js`.

## Realtime

- Live sales and stock updates are handled with WebSockets.
- If no `NEXT_PUBLIC_WS_URL` is configured, the app skips socket connection and keeps data fresh via React Query invalidation.

## Facturacion fiscal

- La configuracion fiscal se administra desde `/settings`.
- Desde esa pantalla se puede guardar el token de Afip SDK y emitir un ticket de prueba real de homologacion para validar CAE y PDF antes de vender.

## Impresion kiosk

- El POS intenta imprimir el ticket automaticamente al cerrar una venta.
- Si la venta es `consumer_final`, imprime ese ticket.
- Si la venta es `fiscal_ticket` y ARCA responde bien, imprime el ticket fiscal.
- Si la venta es `fiscal_ticket` y ARCA queda pendiente o falla, imprime un ticket de consumidor final con advertencia de facturacion pendiente.
- Si el frontend no logra abrir la impresion, cae a descarga de PDF.
- Para Chromium kiosk, iniciar el navegador con `--kiosk --kiosk-printing` y dejar configurada una impresora por defecto que no sea `Save as PDF`.
- La plantilla de venta esta calibrada para papel termico de `76mm`, sin corte automatico, con margen cero en el driver y escala `100%`.

## Deploy

Use these environment variables in your frontend deployment:

- `NEXT_PUBLIC_API_URL=https://<api-de-milan>/`
- `NEXT_PUBLIC_WS_URL` only if you expose a websocket endpoint separately

For local production builds, this repo now includes `.env.production` pointing to the Railway backend.

## Main routes

- `/login`
- `/dashboard`
- `/pos`
- `/products`
- `/products/new`
- `/purchases`
- `/cash-register`
- `/settings`

## Impresión térmica en Windows

El botón **Imprimir en térmica** envía los comprobantes de venta por ESC/POS a la impresora elegida en el asistente. Se puede usar desde el cierre de una venta, el detalle de ventas y el ticket resumen en Comprobantes del detalle de cierre de caja. El alto sigue al contenido y se agregan 8 mm al final para el corte manual.

1. En Windows de 64 bits, abrir `PosMilanThermal.exe` en la computadora donde está instalada la impresora. El ejecutable autocontenido se prepara con el comando de este apartado.
2. En el primer inicio, pegar la URL con la que se abre POS Milan. El asistente guarda su origen en `%LOCALAPPDATA%\POS Milan\thermal-origin.txt`. Si cambia la dirección, cerrar el asistente y borrar ese archivo para configurarla de nuevo.
3. Elegir la impresora por el nombre que figura en Windows, por ejemplo `XP-58` o `80160(Cut) Series`. Para volver a elegir, ejecutar `PosMilanThermal.exe --configurar-impresora` o borrar `%LOCALAPPDATA%\POS Milan\thermal-printer.txt` con el asistente cerrado.
4. Dejar abierta la ventana del asistente, abrir el POS en Chrome o Edge y pulsar **Imprimir en térmica**. Si el navegador solicita permiso de red local, concederlo para la dirección del POS.

Para publicar esta función se debe desplegar el frontend. El asistente se ejecuta en cada PC de caja y conserva su configuración local.

Compilar el asistente desde la raíz con el SDK de .NET 10:

```sh
dotnet publish scripts/thermal-print/windows/PosMilanThermal.csproj -c Release -r win-x64 --self-contained -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -o dist/thermal-windows
```
