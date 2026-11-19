import { NextFunction, Request, Response } from 'express';
import { getDatabaseStatus } from '../config/database';

export function requireDatabase(_req: Request, res: Response, next: NextFunction) {
  const database = getDatabaseStatus();

  if (database.isConnected) {
    return next();
  }

  return res.status(503).json({
    message: 'Database unavailable',
    database,
  });
}
