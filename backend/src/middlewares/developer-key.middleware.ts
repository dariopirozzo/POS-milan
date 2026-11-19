import { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/appError';

export function developerKeyMiddleware(req: Request, _res: Response, next: NextFunction) {
  const configuredKey = process.env.DEVELOPER_MESSAGES_API_KEY?.trim();

  if (!configuredKey) {
    throw new AppError('DEVELOPER_MESSAGES_API_KEY no está configurada', 503);
  }

  const providedKey = req.headers['x-developer-key'];

  if (typeof providedKey !== 'string' || providedKey.trim() !== configuredKey) {
    throw new AppError('Invalid developer key', 401);
  }

  next();
}
