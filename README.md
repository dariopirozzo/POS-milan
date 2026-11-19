# POS-Milan

Punto de venta de Perfumería Milan. El monorepo contiene el frontend de Next.js y la API de Express.

## Desarrollo local

Ejecutá este comando desde la raíz.

```sh
npm run dev
```

Abrí [http://localhost:3002](http://localhost:3002). En el primer ingreso, la app pide crear la cuenta administradora. La API corre en [http://localhost:4001/health](http://localhost:4001/health).

El comando inicia MongoDB en `127.0.0.1:27028` con el replica set `milanLocal`. Prepara las colecciones e índices de `milan-db` según los modelos de la API. Los datos y el log se guardan en `.local/`. Ctrl+C detiene el frontend y el backend. MongoDB sigue en segundo plano.

## Preparar otra copia

Requiere Node.js 20.9 o superior y `mongod` en el PATH.

```sh
npm --prefix backend ci
npm --prefix frontend ci
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
```

Definí valores privados para `JWT_SECRET` y `CONFIG_ENCRYPTION_KEY` en `backend/.env`. Podés generar cada uno con `openssl rand -hex 32`. La facturación ARCA requiere las credenciales del comercio.

## Identidad visual

La interfaz carga PT Sans localmente. Los tonos de la referencia están definidos en `frontend/app/globals.css`. El rótulo Milan es un dibujo vectorial inspirado en la referencia.
