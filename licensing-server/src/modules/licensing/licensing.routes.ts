import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler';
import { authenticate, requireVerifiedEmail } from '../../middleware/authentication';
import { validate } from '../../middleware/validation';
import { authRateLimiter } from '../../middleware/rateLimiter';
import {
  getPublicKeysController,
  refreshLicenseController,
  validateLicenseController,
} from './licensing.controller';
import { refreshLicenseSchema, validateLicenseSchema } from './licensing.schema';

const router = Router();

router.get('/keys', asyncHandler(getPublicKeysController));

router.post(
  '/validate',
  authenticate,
  requireVerifiedEmail,
  authRateLimiter,
  validate(validateLicenseSchema),
  asyncHandler(validateLicenseController)
);

router.post(
  '/refresh',
  authenticate,
  requireVerifiedEmail,
  authRateLimiter,
  validate(refreshLicenseSchema),
  asyncHandler(refreshLicenseController)
);

export default router;

