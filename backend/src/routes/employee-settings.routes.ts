import { Router } from 'express';
import { z } from 'zod';
import { User } from '../models/User';
import { AppError } from '../utils/appError';
import { asyncHandler } from '../utils/asyncHandler';
import { comparePassword, hashPassword } from '../utils/hash';

export const employeeSettingsRoutes = Router();

employeeSettingsRoutes.use((req, res, next) => {
  if (req.user?.role !== 'admin') return res.sendStatus(403);
  res.set('Cache-Control', 'no-store');
  next();
});

employeeSettingsRoutes.get('/', asyncHandler(async (req, res) => {
  const employees = await User.find({ businessId: req.user!.businessId, role: 'employee' })
    .select('name username email disabled').sort({ name: 1, _id: 1 }).lean();
  res.json(employees.map(user => ({
    id: String(user._id), name: user.name, identifier: user.username || user.email,
    enabled: !user.disabled,
  })));
}));

const passwordSchema = z.string().min(8).max(72).refine(value =>
  value.trim().length >= 8 && Buffer.byteLength(value, 'utf8') <= 72,
);

const createSchema = z.object({
  username: z.string().trim().toLowerCase().min(1).max(254).regex(/^[a-z0-9._-]+$/),
  password: passwordSchema,
}).strict();

employeeSettingsRoutes.post('/', asyncHandler(async (req, res) => {
  const { username, password } = createSchema.parse(req.body);
  try {
    const employee = await User.create({
      businessId: req.user!.businessId,
      role: 'employee',
      name: username,
      username,
      password: await hashPassword(password),
    });
    res.status(201).json({
      id: String(employee._id), name: employee.name, identifier: employee.username, enabled: !employee.disabled,
    });
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 11000) {
      throw new AppError('Ese nombre de usuario ya está en uso. Elegí otro.', 409);
    }
    throw error;
  }
}));

const changeSchema = z.union([
  z.object({ enabled: z.boolean() }).strict(),
  z.object({ password: passwordSchema }).strict(),
]);

employeeSettingsRoutes.patch('/:id', asyncHandler(async (req, res) => {
  const change = changeSchema.parse(req.body);
  const filter = {
    _id: z.string().regex(/^[a-f\d]{24}$/i).parse(req.params.id),
    businessId: req.user!.businessId, role: 'employee',
  };
  const user = await User.findOne(filter).select('disabled password accessVersion').lean();
  if (!user) throw new AppError('Vendedor no encontrado', 404);

  let update;
  if ('password' in change) {
    if (await comparePassword(change.password, user.password)) {
      throw new AppError('Elegí una contraseña diferente de la actual.', 400);
    }
    update = { password: await hashPassword(change.password) };
  } else {
    if (change.enabled === !user.disabled) {
      res.sendStatus(204);
      return;
    }
    update = { disabled: !change.enabled };
  }

  // Rotate access atomically. Old sessions stay invalid even after reactivation
  // or when a login was in flight. The existing TTL index removes them on expiry.
  const result = await User.updateOne(
    { ...filter, accessVersion: user.accessVersion ?? { $exists: false } },
    { $set: update, $inc: { accessVersion: 1 } },
  );
  if (!result.matchedCount) throw new AppError('La cuenta cambió. Actualizá e intentá de nuevo.', 409);
  res.sendStatus(204);
}));
