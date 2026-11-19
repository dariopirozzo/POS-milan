import { NextFunction, Request, Response } from 'express';
import { JsonWebTokenError, TokenExpiredError } from 'jsonwebtoken';
import { verifyToken } from '../utils/jwt';

export function authMiddleware(req: Request, res: Response, next: NextFunction) {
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

    req.user = payload;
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
