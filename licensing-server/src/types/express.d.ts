import type { CustomerRole } from '../models/Customer';

declare global {
  namespace Express {
    interface Request {
      correlationId?: string;
      rawBody?: Buffer;
      customer?: {
        id: string;
        email: string;
        name: string;
        role: CustomerRole;
        emailVerified: boolean;
      };
    }
  }
}

export {};

