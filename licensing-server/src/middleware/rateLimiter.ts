import rateLimit from 'express-rate-limit';
import { env } from '../config/environment';
import { ApiResponse } from '../utils/ApiResponse';

export const generalRateLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_MAX,
  skip: (req) => req.path === '/health',
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res
      .status(429)
      .json(ApiResponse.error('Too many requests, please slow down', 'RATE_LIMITED', undefined, req.correlationId));
  },
});

export const authRateLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.AUTH_RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res
      .status(429)
      .json(ApiResponse.error('Too many authentication attempts, try again later', 'RATE_LIMITED', undefined, req.correlationId));
  },
});

