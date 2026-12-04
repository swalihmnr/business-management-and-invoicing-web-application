import type { Request, Response, NextFunction } from 'express';
import type { CustomerRole } from '../models/Customer';
import { ApiError } from '../utils/ApiError';

export function requireRole(...roles: CustomerRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.customer) {
      next(ApiError.unauthorized('Authentication required'));
      return;
    }
    if (!roles.includes(req.customer.role)) {
      next(ApiError.forbidden('Insufficient privileges for this operation'));
      return;
    }
    next();
  };
}

