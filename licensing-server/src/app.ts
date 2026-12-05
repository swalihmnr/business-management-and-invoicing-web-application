import express, { Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/environment';
import { correlationIdMiddleware } from './middleware/correlationId';
import { generalRateLimiter } from './middleware/rateLimiter';
import { errorHandler } from './middleware/errorHandler';
import { ApiError } from './utils/ApiError';
import apiRouter from './routes';

export function parseAllowedOrigins(raw: string): string[] {
  return raw
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function isCorsOriginAllowed(requestOrigin: string | undefined, allowedOrigins: string[]): boolean {
  if (!requestOrigin) return true;
  const normalized = requestOrigin.trim().replace(/\/+$/, '');
  return allowedOrigins.includes('*') || allowedOrigins.includes(normalized);
}

export function createApp() {
  const app = express();

  app.set('trust proxy', env.TRUST_PROXY ? 1 : false);
  app.disable('x-powered-by');

  app.use(correlationIdMiddleware);
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  const allowedOrigins = parseAllowedOrigins(env.CORS_ORIGIN);

  app.use(
    cors({
      origin: (requestOrigin, callback) => {
        callback(null, isCorsOriginAllowed(requestOrigin, allowedOrigins));
      },
      credentials: true,
    })
  );

  // Preserve rawBody for Razorpay webhook signature verification (Phase 8)
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as Request).rawBody = buf;
      },
    })
  );

  app.use('/api', generalRateLimiter, apiRouter);

  app.use((req: Request, _res: Response, next) => {
    next(ApiError.notFound(`Route ${req.method} ${req.originalUrl} not found`));
  });

  app.use(errorHandler);

  return app;
}

export const app = createApp();
export default app;

