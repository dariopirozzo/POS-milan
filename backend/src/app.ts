import 'dotenv/config';
import { sessionsRoutes } from './routes/sessions.routes';
import cors from 'cors';
import { exportsRoutes } from './routes/exports.routes';
import express from 'express';
import { getDatabaseStatus } from './config/database';
import { requireDatabase } from './middlewares/database.middleware';
import { errorHandler } from './middlewares/error.middleware';
import { dsiHistoryRoutes } from './routes/dsi-history.routes';
import { authRoutes } from './routes/auth.routes';
import { productsRoutes } from './routes/products.routes';
import { salesRoutes } from './routes/sales.routes';
import { purchasesRoutes } from './routes/purchases.routes';
import { purchaseOrdersRoutes } from './routes/purchase-orders.routes';
import { suppliersRoutes } from './routes/suppliers.routes';
import { analyticsRoutes } from './routes/analytics.routes';
import { cashRegisterRoutes } from './routes/cash-register.routes';
import { customersRoutes } from './routes/customers.routes';
import { settingsRoutes } from './routes/settings.routes';
import { notificationsRoutes } from './routes/notifications.routes';

export const app = express();

const corsOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
const allowVercelPreviews = process.env.CORS_ALLOW_VERCEL_PREVIEWS !== 'false';

function isAllowedOrigin(origin: string) {
  if (!origin) {
    return true;
  }

  if (!corsOrigins.length) {
    return true;
  }

  if (corsOrigins.includes(origin)) {
    return true;
  }

  if (allowVercelPreviews && /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin)) {
    return true;
  }

  return false;
}

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || isAllowedOrigin(origin)) {
        return callback(null, true);
      }

      return callback(new Error(`Origin not allowed by CORS: ${origin}`));
    },
    credentials: true,
  })
);
app.use('/exports', requireDatabase, exportsRoutes);
app.use(express.json());

app.get('/health', (_req, res) => {
  const database = getDatabaseStatus();

  res.status(200).json({
    status: database.isConnected ? 'ok' : 'degraded',
    service: 'pos-milan-backend',
    database,
  });
});

app.use('/dsi-history', requireDatabase, dsiHistoryRoutes);
app.use('/auth', requireDatabase, authRoutes, sessionsRoutes);
app.use('/products', requireDatabase, productsRoutes);
app.use('/sales', requireDatabase, salesRoutes);
app.use('/purchases', requireDatabase, purchasesRoutes);
app.use('/suppliers', requireDatabase, suppliersRoutes);
app.use('/purchase-orders', requireDatabase, purchaseOrdersRoutes);
app.use('/analytics', requireDatabase, analyticsRoutes);
app.use('/cash-register', requireDatabase, cashRegisterRoutes);
app.use('/customers', requireDatabase, customersRoutes);
app.use('/settings', requireDatabase, settingsRoutes);
app.use('/notifications', requireDatabase, notificationsRoutes);

app.use((_req, res) => {
  res.status(404).json({ message: 'Ruta no encontrada' });
});

app.use(errorHandler);
