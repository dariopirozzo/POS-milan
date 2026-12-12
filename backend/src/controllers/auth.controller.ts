import { Request, Response } from 'express';
import { authService } from '../services/auth.service';
import { asyncHandler } from '../utils/asyncHandler';

export const getLoginStatus = asyncHandler(async (_req: Request, res: Response) => {
  res.set('Cache-Control', 'no-store').json({ available: await authService.hasUsers() });
});

export const login = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.login(req.body, req.get('user-agent'));
  res.set('Cache-Control', 'no-store').status(200).json(result);
});
