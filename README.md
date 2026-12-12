# POS-Milan

Punto de venta de Perfumería Milan. El monorepo contiene el frontend de Next.js y la API de Express.

## Desarrollo local

Ejecutá este comando desde la raíz.

```sh
npm run dev
```

Abrí [http://localhost:3002](http://localhost:3002). Si todavía no hay usuarios, la app indica que te pongas en contacto con el administrador. El alta de administradores es manual. Desde Configuración, los administradores pueden crear vendedores, gestionar su acceso y cerrar sesiones. La API corre en [http://localhost:4001/health](http://localhost:4001/health).

El comando inicia MongoDB en `127.0.0.1:27028` con el replica set `milanLocal`. Prepara las colecciones e índices de `milan-db` según los modelos de la API. Los datos y el log se guardan en `.local/`. Ctrl+C detiene el frontend y el backend. MongoDB sigue en segundo plano.

## Acceso local con ngrok

Con ngrok instalado y autenticado, detené el proceso de desarrollo anterior y ejecutá desde la raíz.

```sh
npm run dev:tunnel
```

El comando inicia MongoDB local, frontend, backend y ngrok. Imprime una URL HTTPS para abrir el POS desde otro dispositivo. La API está disponible bajo esa misma URL en `/api`, por ejemplo `https://tu-dominio.ngrok-free.app/api/health`. Las llamadas del navegador usan `/api` y el frontend las envía a Express en `127.0.0.1:4001`.

El proxy admite cuerpos de hasta 32 MB, y Express aplica después los límites propios de cada endpoint. El arranque configura en sus procesos el origen exacto del túnel para Next.js y CORS. Usa la autenticación existente de Milan. Ctrl+C detiene ngrok, frontend y backend. MongoDB sigue en segundo plano.

Para usar un dominio reservado de tu cuenta, podés ejecutar `NGROK_URL=https://tu-dominio.ngrok-free.app npm run dev:tunnel`. Si ngrok pide configurar la cuenta, ejecutá `ngrok config add-authtoken TU_TOKEN` con tu token privado. Ngrok puede mostrar su aviso inicial de visita en el navegador.

## Preparar otra copia

Requiere Node.js 20.9 o superior y `mongod` en el PATH.

```sh
npm --prefix backend ci
npm --prefix frontend ci
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
```

Definí valores privados para `JWT_SECRET` y `CONFIG_ENCRYPTION_KEY` en `backend/.env`. Podés generar cada uno con `openssl rand -hex 32`. La facturación ARCA requiere las credenciales del comercio.

## Pedidos a proveedores

La sección Pedidos arma pedidos sobre el Excel de cada proveedor y descarga el mismo archivo con las cantidades. Ver [docs/pedidos-proveedores.md](docs/pedidos-proveedores.md).

## Identidad visual

La interfaz carga PT Sans localmente. Los tonos de la referencia están definidos en `frontend/app/globals.css`. El rótulo Milan es un dibujo vectorial inspirado en la referencia.
