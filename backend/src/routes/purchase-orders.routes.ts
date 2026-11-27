import express, { Router } from 'express';
import { z } from 'zod';
import { authMiddleware } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validate.middleware';
import {
  MAX_FILE_BYTES, buildDownload, chooseBaseline, createDraft, deleteDraft, getDraft, listDrafts, saveHeaderFields, saveQuantities,
} from '../services/purchase-orders/purchase-orders.service';
import { MAX_QUANTITY } from '../services/purchase-orders/templates/types';
import { AppError } from '../utils/appError';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();
const id = z.string().regex(/^[a-fA-F0-9]{24}$/);
const empty = z.object({});
const owner = (businessId?: string) => {
  if (!businessId) throw new AppError('Unauthorized', 401);
  return businessId;
};

router.use(authMiddleware);

router.get('/', validate(z.object({ body: empty, params: empty, query: empty })), asyncHandler(async (req, res) => {
  res.json({ items: await listDrafts(owner(req.user?.businessId)) });
}));

// The .xlsx travels as raw bytes; its original name comes in a URI-encoded header.
router.post('/', express.raw({ type: () => true, limit: MAX_FILE_BYTES }), asyncHandler(async (req, res) => {
  const businessId = owner(req.user?.businessId);
  const header = req.header('x-file-name');
  let fileName = '';
  try {
    fileName = header ? decodeURIComponent(header) : '';
  } catch {
    throw new AppError('El nombre del archivo no es válido.', 400);
  }
  const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  res.status(201).json(await createDraft(businessId, fileName, body));
}));

router.get('/:id', validate(z.object({ body: empty, params: z.object({ id }), query: empty })), asyncHandler(async (req, res) => {
  res.json(await getDraft(owner(req.user?.businessId), req.params.id));
}));

router.delete('/:id', validate(z.object({ body: empty, params: z.object({ id }), query: empty })), asyncHandler(async (req, res) => {
  await deleteDraft(owner(req.user?.businessId), req.params.id);
  res.status(204).end();
}));

router.post('/:id/baseline', validate(z.object({
  body: z.object({ mode: z.enum(['keep', 'empty']) }), params: z.object({ id }), query: empty,
})), asyncHandler(async (req, res) => {
  res.json(await chooseBaseline(owner(req.user?.businessId), req.params.id, req.body.mode));
}));

router.patch('/:id/quantities', validate(z.object({
  body: z.object({
    items: z.array(z.object({ rowId: z.string().min(1).max(40), quantity: z.number().int().min(0).max(MAX_QUANTITY) })).min(1).max(500),
  }),
  params: z.object({ id }), query: empty,
})), asyncHandler(async (req, res) => {
  res.json(await saveQuantities(owner(req.user?.businessId), req.params.id, req.body.items));
}));

router.patch('/:id/header', validate(z.object({
  body: z.object({ fields: z.array(z.object({ id: z.string().min(1).max(20), value: z.string().max(500) })).min(1).max(20) }),
  params: z.object({ id }), query: empty,
})), asyncHandler(async (req, res) => {
  res.json(await saveHeaderFields(owner(req.user?.businessId), req.params.id, req.body.fields));
}));

router.get('/:id/download', validate(z.object({ body: empty, params: z.object({ id }), query: empty })), asyncHandler(async (req, res) => {
  const { fileName, buffer } = await buildDownload(owner(req.user?.businessId), req.params.id);
  const fallback = fileName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(fileName).replace(/['()*]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)}`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(buffer);
}));

export const purchaseOrdersRoutes = router;
