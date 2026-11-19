import { Request, Response } from 'express';
import { authService } from '../services/auth.service';
import { asyncHandler } from '../utils/asyncHandler';

export const getBootstrapStatus = asyncHandler(async (_req: Request, res: Response) => {
  const requiresSetup = await authService.requiresSetup();
  res.status(200).json({ requiresSetup });
});

export const registerInitialUser = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.registerInitialUser(req.body);
  res.status(201).json(result);
});

export const login = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.login(req.body);
  res.status(200).json(result);
});
