import type { Request, Response, NextFunction } from 'express';
import { ApiError } from '../utils/ApiError';

/**
 * Ensures the authenticated user has a valid business.
 * Attach after `authenticate` middleware.
 */
export function requireBusiness(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user?.businessId) {
    next(ApiError.forbidden('No business profile found. Please complete your registration.'));
    return;
  }
  next();
}

