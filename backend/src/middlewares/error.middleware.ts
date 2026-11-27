import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../utils/appError';

export function errorHandler(error: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (error instanceof ZodError) {
    return res.status(400).json({
      message: 'Validation error',
      errors: error.errors.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }

  if (error instanceof AppError) {
    return res.status(error.statusCode).json({
      message: error.message,
    });
  }

  if (typeof error === 'object' && error !== null && (error as { type?: string }).type === 'entity.too.large') {
    return res.status(413).json({ message: 'El archivo supera el tamaño máximo de 12 MB.' });
  }

  console.error(error);
  return res.status(500).json({
    message: 'Internal server error',
  });
}
