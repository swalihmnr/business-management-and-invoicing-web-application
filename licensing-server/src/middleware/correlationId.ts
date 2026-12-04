import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';

export function correlationIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const headerVal = req.headers['x-correlation-id'];
  const correlationId =
    typeof headerVal === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(headerVal.trim())
      ? headerVal.trim()
      : crypto.randomUUID();

  req.correlationId = correlationId;
  res.setHeader('X-Correlation-ID', correlationId);
  next();
}

