import type { Request, Response, NextFunction } from 'express';
import { Customer } from '../models/Customer';
import { ApiError } from '../utils/ApiError';
import { verifyAccessToken } from '../utils/tokens';

export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      throw ApiError.unauthorized('Missing Bearer authentication token');
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      throw ApiError.unauthorized('Empty authentication token');
    }

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      throw ApiError.unauthorized('Invalid or expired authentication token');
    }

    const customer = await Customer.findById(payload.sub).select(
      '_id name email role accountStatus emailVerified'
    );

    if (!customer || customer.accountStatus === 'suspended' || customer.accountStatus === 'deleted') {
      throw ApiError.unauthorized('Account not found or access disabled');
    }

    req.customer = {
      id: String(customer._id),
      name: customer.name,
      email: customer.email,
      role: customer.role,
      emailVerified: customer.emailVerified,
    };

    next();
  } catch (err) {
    next(err);
  }
}

export function requireVerifiedEmail(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  if (!req.customer) {
    next(ApiError.unauthorized('Authentication required'));
    return;
  }
  if (!req.customer.emailVerified) {
    next(ApiError.forbidden('Email verification is required for this operation', 'EMAIL_NOT_VERIFIED'));
    return;
  }
  next();
}

