import { withHistoricalSaleLines } from '../services/historical-sale-lines';
import { Router } from 'express';
import mongoose, { Types } from 'mongoose';
import { authMiddleware } from '../middlewares/auth.middleware';
import { AppError } from '../utils/appError';
import { asyncHandler } from '../utils/asyncHandler';

export const dsiHistoryRoutes = Router();
dsiHistoryRoutes.get('/:module', authMiddleware, asyncHandler(async (req, res) => {
  const stage = req.params.module;
  if (stage !== 'ventas' && stage !== 'cajas') throw new AppError('Módulo desconocido', 404);
  const before = req.query.before;
  if (before !== undefined && (typeof before !== 'string' || !/^\d{1,10}$/.test(before))) throw new AppError('Cursor inválido', 400);
  if (!req.user?.businessId) throw new AppError('Sesión inválida', 401);
  const businessId = new Types.ObjectId(req.user.businessId);
  const db = mongoose.connection.db!;
  const sales = stage === 'ventas';
  const key = sales ? 'IdMovimiento' : 'Id';
  const projection = sales
    ? { IdMovimiento: 1, Fecha: 1, Numero: 1, comprobante: 1, Signo: 1, ImpTotal: 1, FechaBaja: 1, 'detalle.CodArticulo': 1, 'detalle.Descripcion': 1, 'detalle.Cantidad': 1, 'detalle.ImpUnitario': 1, imputaciones: 1 }
    : { Id: 1, Usuario: 1, Apertura: 1, Cierre: 1, AperturaCaja: 1, CierreCaja: 1 };
  const collection = sales ? 'sales' : 'cashregistersessions';
  if (!await db.collection(collection).countDocuments({ businessId, source: 'dsi' })) { res.json({ imported: false, items: [], next: null }); return; }
  const filter = sales
    ? { businessId, source: 'dsi', ...(before === undefined ? {} : { [key]: { $lt: Number(before) } }) }
    : { businessId, source: 'dsi', ...(before === undefined ? {} : { [key]: { $lt: Number(before) } }) };
  const rows = await db.collection(collection).find(filter, { projection: projection }).sort({ [key]: -1 }).limit(26).toArray();
  const page = rows.slice(0, 25);
  const items = (sales ? await withHistoricalSaleLines(page) : page).map(({ _id, ...row }) => row);
  res.json({ imported: true, items, next: rows.length > 25 ? items[24][key] : null });
}));
