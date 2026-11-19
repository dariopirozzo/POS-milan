import { Business } from '../models/Business';
import { User } from '../models/User';
import { AppError } from '../utils/appError';
import { decryptString, encryptString } from '../utils/crypto';
import { comparePassword, hashPassword } from '../utils/hash';
import { afipBillingService } from './afip-billing.service';

function formatArcaCuil(value?: string | null) {
  const digits = String(value ?? '')
    .replace(/\D/g, '')
    .trim();

  if (!digits) {
    return '';
  }

  if (!/^\d{11}$/.test(digits)) {
    throw new AppError('El CUIL debe tener 11 dígitos', 400);
  }

  return `${digits.slice(0, 2)}-${digits.slice(2, 10)}-${digits.slice(10)}`;
}

function sanitizeSettings(input: {
  user: {
    _id: unknown;
    name: string;
    email: string;
    role: 'admin' | 'employee';
    createdAt: Date;
  };
  business: {
    _id: unknown;
    name: string;
    address: string;
    taxRate?: number;
      arcaCuil?: string;
      arcaTokenEncrypted?: string;
      arcaToken?: string;
      arcaTokenUpdatedAt?: Date;
      createdAt: Date;
      updatedAt: Date;
  };
}) {
  return {
    profile: {
      id: String(input.user._id),
      name: input.user.name,
      email: input.user.email,
      role: input.user.role,
      createdAt: input.user.createdAt,
    },
    business: {
      id: String(input.business._id),
      name: input.business.name,
      address: input.business.address,
      taxRate: Number(input.business.taxRate ?? 21),
      arcaCuil: formatArcaCuil(input.business.arcaCuil),
      arcaToken:
        input.business.arcaToken ??
        (input.business.arcaTokenEncrypted ? decryptString(input.business.arcaTokenEncrypted) : ''),
      hasArcaToken: Boolean(input.business.arcaTokenEncrypted),
      arcaTokenUpdatedAt: input.business.arcaTokenUpdatedAt ?? null,
      createdAt: input.business.createdAt,
      updatedAt: input.business.updatedAt,
    },
  };
}

async function loadSettingsContext(userId: string, businessId: string) {
  const [user, business] = await Promise.all([
    User.findOne({ _id: userId, businessId }),
    Business.findById(businessId),
  ]);

  if (!user || !business) {
    throw new AppError('No se encontró el contexto de configuración', 404);
  }

  return { user, business };
}

export class SettingsService {
  async getSettings(userId: string, businessId: string) {
    const context = await loadSettingsContext(userId, businessId);
    return sanitizeSettings(context);
  }

  async updateProfile(
    userId: string,
    businessId: string,
    input: { name?: string; email?: string }
  ) {
    const { user, business } = await loadSettingsContext(userId, businessId);

    if (input.email && input.email.toLowerCase() !== user.email.toLowerCase()) {
      const existing = await User.findOne({ email: input.email.toLowerCase(), _id: { $ne: userId } });
      if (existing) {
        throw new AppError('El correo electrónico ya está en uso', 409);
      }
      user.email = input.email.toLowerCase();
    }

    if (input.name) {
      user.name = input.name;
    }

    await user.save();
    return sanitizeSettings({ user, business });
  }

  async changePassword(
    userId: string,
    businessId: string,
    input: { currentPassword: string; newPassword: string }
  ) {
    const { user } = await loadSettingsContext(userId, businessId);
    const valid = await comparePassword(input.currentPassword, user.password);

    if (!valid) {
      throw new AppError('La contraseña actual es incorrecta', 400);
    }

    user.password = await hashPassword(input.newPassword);
    await user.save();

    return { success: true };
  }

  async updateBusiness(
    userId: string,
    businessId: string,
    input: {
      taxRate?: number;
      arcaCuil?: string;
      arcaToken?: string;
    }
  ) {
    const { user, business } = await loadSettingsContext(userId, businessId);

    if (typeof input.taxRate === 'number') business.taxRate = input.taxRate;
    if (typeof input.arcaCuil === 'string') business.arcaCuil = formatArcaCuil(input.arcaCuil);
    if (typeof input.arcaToken === 'string' && input.arcaToken.trim()) {
      business.arcaTokenEncrypted = encryptString(input.arcaToken.trim());
      business.arcaTokenUpdatedAt = new Date();
    }

    await business.save();

    return sanitizeSettings({ user, business });
  }

  async createAfipTestTicket(userId: string, businessId: string) {
    const { user, business } = await loadSettingsContext(userId, businessId);

    return afipBillingService.createTestFiscalTicket({
      business,
      requestedBy: user.name,
    });
  }
}

export const settingsService = new SettingsService();
