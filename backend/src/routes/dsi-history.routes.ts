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
  const imported = await db.collection<{ _id: string; businessId: Types.ObjectId; completedAt: Date }>('dsi_migraciones').findOne({ businessId, _id: businessId + ':' + stage, completedAt: { $exists: true } });
  if (!imported) { res.json({ imported: false, items: [], next: null }); return; }

  const sales = stage === 'ventas';
  const key = sales ? 'IdMovimiento' : 'Id';
  const projection = sales
    ? { IdMovimiento: 1, Fecha: 1, Numero: 1, comprobante: 1, Signo: 1, ImpTotal: 1, FechaBaja: 1, 'detalle.CodArticulo': 1, 'detalle.Descripcion': 1, 'detalle.Cantidad': 1, 'detalle.ImpUnitario': 1, imputaciones: 1 }
    : { Id: 1, Usuario: 1, Apertura: 1, Cierre: 1, AperturaCaja: 1, CierreCaja: 1 };
  const filter = before === undefined ? { businessId } : { businessId, [key]: { $lt: Number(before) } };
  const rows = await db.collection('dsi_' + stage).find(filter, { projection: { ...projection, _id: 0 } }).sort({ [key]: -1 }).limit(26).toArray();
  const items = rows.slice(0, 25);
  res.json({ imported: true, items, next: rows.length > 25 ? items[24][key] : null });
}));
