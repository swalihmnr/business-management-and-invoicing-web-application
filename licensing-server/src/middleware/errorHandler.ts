import type { Request, Response, NextFunction } from 'express';
import { ApiError } from '../utils/ApiError';
import { ApiResponse } from '../utils/ApiResponse';
import { logger } from '../utils/logger';

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const correlationId = req.correlationId;

  if (err instanceof ApiError) {
    res
      .status(err.statusCode)
      .json(ApiResponse.error(err.message, err.code, err.details, correlationId));
    return;
  }

  // Mongoose duplicate key error (E11000)
  if (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code: number }).code === 11000
  ) {
    res
      .status(409)
      .json(ApiResponse.error('Resource already exists', 'CONFLICT', undefined, correlationId));
    return;
  }

  // Mongoose cast/validation errors
  if (err instanceof Error && err.name === 'CastError') {
    res
      .status(400)
      .json(ApiResponse.error('Invalid identifier format', 'INVALID_ID', undefined, correlationId));
    return;
  }

  logger.error({ err, correlationId, path: req.originalUrl, method: req.method }, 'Unhandled licensing server error');

  res
    .status(500)
    .json(ApiResponse.error('Internal server error', 'INTERNAL_ERROR', undefined, correlationId));
}

