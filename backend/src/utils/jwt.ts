import jwt from 'jsonwebtoken';
import { IUserRole } from '../models/User';
import { AppError } from './appError';

export interface JwtPayload {
  sid: string;
  userId: string;
  businessId: string;
  role: IUserRole;
  email: string;
}

export function generateToken(payload: JwtPayload) {
  const secret = process.env.JWT_SECRET;
  const expiresIn = (process.env.JWT_EXPIRES_IN || '7d') as jwt.SignOptions['expiresIn'];

  if (!secret) {
    throw new AppError('JWT_SECRET is not configured', 500);
  }

  return jwt.sign(payload, secret, { expiresIn });
}

export function verifyToken(token: string): JwtPayload & { exp: number } {
  const secret = process.env.JWT_SECRET;

  if (!secret) {
    throw new AppError('JWT_SECRET is not configured', 500);
  }

  return jwt.verify(token, secret) as JwtPayload & { exp: number };
}
