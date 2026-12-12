import { NextFunction, Request, Response } from 'express';
import { JsonWebTokenError, TokenExpiredError } from 'jsonwebtoken';
import { verifyToken } from '../utils/jwt';

import { employeeMayAccess } from './employee-access';
import { LoginSession, sessionFilter } from '../models/LoginSession';
import { User } from '../models/User';

export async function authMiddleware(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      code: 'AUTH_TOKEN_MISSING',
      message: 'Falta el token de autenticación',
    });
  }

  const token = authHeader.split(' ')[1];

  try {
    const payload = verifyToken(token);

    if (!payload.sid) return res.status(401).json({ message: 'Volvé a iniciar sesión' });
    const [account, session] = await Promise.all([
      User.findOne({ _id: payload.userId, businessId: payload.businessId }).select('role disabled accessVersion').lean(),
      LoginSession.findOne({
        ...sessionFilter(payload.sid), businessId: payload.businessId, userId: payload.userId,
        role: payload.role, expiresAt: { $gt: new Date() },
      }).select('accessVersion').lean(),
    ]);
    if (!session) return res.status(401).json({ message: 'Sesión cerrada' });
    if (!account || account.disabled || account.role !== payload.role ||
        (account.accessVersion ?? 0) !== (session.accessVersion ?? 0)) {
      return res.status(401).json({ message: 'La sesión ya no está activa' });
    }
    req.user = { ...payload, role: account.role };
    if (account.role !== 'admin') {
      if (account.role !== 'employee' || !employeeMayAccess(req)) {
        return res.status(403).json({ message: 'Acceso reservado a administración' });
      }
    }
    return next();
  } catch (error) {
    if (error instanceof TokenExpiredError) {
      return res.status(401).json({
        code: 'AUTH_TOKEN_EXPIRED',
        message: 'Tu sesión expiró. Iniciá sesión nuevamente.',
      });
    }

    if (error instanceof JsonWebTokenError) {
      return res.status(401).json({
        code: 'AUTH_TOKEN_INVALID',
        message: 'El token de autenticación no es válido',
      });
    }

    return next(error);
  }
}
