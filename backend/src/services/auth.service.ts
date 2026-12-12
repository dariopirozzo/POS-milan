import { IUserRole, User } from '../models/User';
import { AppError } from '../utils/appError';
import { comparePassword } from '../utils/hash';
import { startSession } from './sessions.service';

interface LoginInput {
  browserId?: string;
  identifier?: string;
  email?: string;
  password: string;
}

function sanitizeUser(user: {
  _id: unknown;
  name: string;
  email?: string;
  username?: string;
  role: IUserRole;
  businessId: unknown;
  createdAt: Date;
}) {
  return {
    _id: String(user._id),
    name: user.name,
    email: user.email,
    username: user.username,
    role: user.role,
    businessId: String(user.businessId),
    createdAt: user.createdAt,
  };
}

export class AuthService {
  async hasUsers() {
    return Boolean(await User.exists({}));
  }

  async login(input: LoginInput, agent?: string) {
    const identifier = (input.identifier ?? input.email ?? '').trim().toLowerCase();
    const user = identifier ? await User.findOne(identifier.includes('@')
      ? { email: identifier }
      : { username: identifier }) : null;

    if (!user) {
      throw new AppError('Usuario o contraseña inválidos', 401);
    }

    const isValidPassword = await comparePassword(input.password, user.password);

    if (!isValidPassword) {
      throw new AppError('Usuario o contraseña inválidos', 401);
    }

    if (user.disabled) {
      throw new AppError('Tu usuario está deshabilitado. Por favor, contactate con el administrador.', 403);
    }

    const token = await startSession({
      userId: String(user._id),
      businessId: String(user.businessId),
      role: user.role,
      email: user.email ?? "",
    }, agent, user.accessVersion, input.browserId);

    return {
      token,
      user: sanitizeUser(user),
    };
  }
}

export const authService = new AuthService();
