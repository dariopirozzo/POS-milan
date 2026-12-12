import { IUserRole } from '../models/User';

declare global {
  namespace Express {
    interface Request {
      user?: {
        sid: string;
        userId: string;
        businessId: string;
        role: IUserRole;
        email: string;
      };
    }
  }
}

export {};
