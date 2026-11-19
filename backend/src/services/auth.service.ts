import mongoose from 'mongoose';
import { Business } from '../models/Business';
import { IUserRole, User } from '../models/User';
import { AppError } from '../utils/appError';
import { comparePassword, hashPassword } from '../utils/hash';
import { generateToken } from '../utils/jwt';

const SHARED_BUSINESS_NAME = 'Milan';
const FALLBACK_SHARED_BUSINESS_ADDRESS =
  process.env.SHARED_BUSINESS_ADDRESS?.trim() || 'Direccion no configurada';

interface RegisterInput {
  name: string;
  email: string;
  password: string;
  role?: IUserRole;
}

interface LoginInput {
  email: string;
  password: string;
}

function sanitizeUser(user: {
  _id: unknown;
  name: string;
  email: string;
  role: IUserRole;
  businessId: unknown;
  createdAt: Date;
}) {
  return {
    _id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
    businessId: String(user.businessId),
    createdAt: user.createdAt,
  };
}

export class AuthService {
  async requiresSetup() {
    const existingUser = await User.exists({});
    return !existingUser;
  }

  private async getOrCreateSharedBusiness(session: mongoose.ClientSession) {
    const existingBusiness = await Business.findOne().sort({ createdAt: 1 }).session(session);

    if (existingBusiness) {
      let shouldSave = false;

      if (existingBusiness.name !== SHARED_BUSINESS_NAME) {
        existingBusiness.name = SHARED_BUSINESS_NAME;
        shouldSave = true;
      }

      if (!existingBusiness.address?.trim()) {
        existingBusiness.address = FALLBACK_SHARED_BUSINESS_ADDRESS;
        shouldSave = true;
      }

      if (shouldSave) {
        await existingBusiness.save({ session });
      }

      return existingBusiness;
    }

    const [createdBusiness] = await Business.create(
      [
        {
          name: SHARED_BUSINESS_NAME,
          address: FALLBACK_SHARED_BUSINESS_ADDRESS,
        },
      ],
      { session }
    );

    return createdBusiness;
  }

  async register(input: RegisterInput) {
    const existingUser = await User.findOne({ email: input.email.toLowerCase() });

    if (existingUser) {
      throw new AppError('El correo electrónico ya está en uso', 409);
    }

    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      const business = await this.getOrCreateSharedBusiness(session);

      const hashedPassword = await hashPassword(input.password);
      const [user] = await User.create(
        [
          {
            name: input.name,
            email: input.email.toLowerCase(),
            password: hashedPassword,
            businessId: String(business._id),
            role: input.role || 'admin',
          },
        ],
        { session }
      );

      const token = generateToken({
        userId: String(user._id),
        businessId: String(user.businessId),
        role: user.role,
        email: user.email,
      });

      await session.commitTransaction();

      return {
        token,
        user: sanitizeUser(user),
      };
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  async registerInitialUser(input: RegisterInput) {
    const requiresSetup = await this.requiresSetup();

    if (!requiresSetup) {
      throw new AppError('La configuración inicial ya fue completada', 403);
    }

    return this.register({
      ...input,
      role: 'admin',
    });
  }

  async login(input: LoginInput) {
    const user = await User.findOne({ email: input.email.toLowerCase() });

    if (!user) {
      throw new AppError('Correo o contraseña inválidos', 401);
    }

    const isValidPassword = await comparePassword(input.password, user.password);

    if (!isValidPassword) {
      throw new AppError('Correo o contraseña inválidos', 401);
    }

    const token = generateToken({
      userId: String(user._id),
      businessId: String(user.businessId),
      role: user.role,
      email: user.email,
    });

    return {
      token,
      user: sanitizeUser(user),
    };
  }
}

export const authService = new AuthService();
