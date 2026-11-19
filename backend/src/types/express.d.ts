import { IUserRole } from '../models/User';

declare global {
  namespace Express {
    interface Request {
      user?: {
        userId: string;
        businessId: string;
        role: IUserRole;
        email: string;
      };
    }
  }
}

export {};
