import { Router } from 'express';
import { z } from 'zod';
import { authMiddleware } from '../middlewares/auth.middleware';
import { BrowserLabel, LoginSession, sessionFilter } from '../models/LoginSession';
import { asyncHandler } from '../utils/asyncHandler';
import { AppError } from '../utils/appError';

export const sessionsRoutes = Router();
sessionsRoutes.use(authMiddleware);

const presence = z.object({
  section: z.enum(['/dashboard', '/pos', '/products', '/products/categories', '/customers',
    '/suppliers', '/purchase-orders', '/purchases', '/sales', '/cash-register', '/settings', '']).optional(),
});

sessionsRoutes.post('/presence', asyncHandler(async (req, res) => {
  const { section } = presence.parse(req.body);
  const { matchedCount } = await LoginSession.updateOne(
    { ...sessionFilter(req.user!.sid), businessId: req.user!.businessId },
    { $set: { lastSeen: new Date(), ...(section === undefined ? {} : { section }) } },
  );
  if (!matchedCount) throw new AppError('Sesión cerrada', 401);
  res.sendStatus(204);
}));

sessionsRoutes.post('/logout', asyncHandler(async (req, res) => {
  await LoginSession.deleteOne({ ...sessionFilter(req.user!.sid), businessId: req.user!.businessId });
  res.sendStatus(204);
}));

sessionsRoutes.use('/sessions', (req, res, next) => {
  if (req.user?.role !== 'admin') return res.sendStatus(403);
  next();
});

sessionsRoutes.get('/sessions', asyncHandler(async (req, res) => {
  const { businessId, sid } = req.user!;
  const sessions = await LoginSession.find({ businessId, expiresAt: { $gt: new Date() } })
    .sort({ connectedAt: -1 })
    .populate<{ userId: { name: string; username?: string; role: string; accessVersion?: number } | null }>({
      path: 'userId', match: { businessId, disabled: { $ne: true } }, select: 'name username role accessVersion',
    }).lean();
  const browserKeys = [...new Set(sessions.flatMap(row => row.browserKey ? [row.browserKey] : []))];
  const labels = new Map((await BrowserLabel.find({ businessId, _id: { $in: browserKeys } }).lean())
    .map(label => [label._id, label.name]));
  res.set('Cache-Control', 'no-store').json(sessions.flatMap(row => {
    if (!row.userId || row.userId.role !== row.role || (row.userId.accessVersion ?? 0) !== (row.accessVersion ?? 0)) return [];
    return [{
      id: row.sid ?? row._id, current: (row.sid ?? row._id) === sid,
      browserCode: row.browserKey?.slice(0, 6).toUpperCase() ?? null,
      browserName: row.browserKey ? labels.get(row.browserKey) ?? null : null,
      user: row.userId.username || row.userId.name,
      role: row.role, device: row.device, section: row.section,
      connectedAt: row.connectedAt, lastSeen: row.lastSeen,
      online: Date.now() - row.lastSeen.getTime() < 45000,
    }];
  }));
}));

sessionsRoutes.patch('/sessions/:id/label', asyncHandler(async (req, res) => {
  const { businessId } = req.user!;
  const sid = z.string().uuid().parse(req.params.id);
  const { name } = z.object({ name: z.string().trim().max(40) }).strict().parse(req.body);
  const session = await LoginSession.findOne({ businessId, sid, expiresAt: { $gt: new Date() } }).lean();
  if (!session?.browserKey) throw new AppError('Sesión no encontrada', 404);
  const key = { businessId, _id: session.browserKey };
  if (name) await BrowserLabel.updateOne(key, { $set: { name } }, { upsert: true });
  else await BrowserLabel.deleteOne(key);
  res.sendStatus(204);
}));

sessionsRoutes.delete('/sessions/:id', asyncHandler(async (req, res) => {
  const { businessId, sid } = req.user!;
  const id = z.string().uuid().parse(req.params.id);
  if (id === sid) throw new AppError('Usá Salir para cerrar tu propia sesión', 400);
  const result = await LoginSession.deleteOne({ ...sessionFilter(id), businessId });
  if (!result.deletedCount) throw new AppError('Sesión no encontrada', 404);
  res.sendStatus(204);
}));
