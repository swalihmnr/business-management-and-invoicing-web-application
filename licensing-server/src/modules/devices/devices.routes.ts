import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler';
import { authenticate, requireVerifiedEmail } from '../../middleware/authentication';
import { validate } from '../../middleware/validation';
import { authRateLimiter } from '../../middleware/rateLimiter';
import {
  challengeController,
  deactivateDeviceController,
  registerDeviceController,
} from './devices.controller';
import {
  challengeSchema,
  deactivateDeviceSchema,
  registerDeviceSchema,
} from './devices.schema';

const router = Router();

router.use(authenticate, requireVerifiedEmail);

router.post('/challenge', authRateLimiter, validate(challengeSchema), asyncHandler(challengeController));
router.post('/register', authRateLimiter, validate(registerDeviceSchema), asyncHandler(registerDeviceController));
router.post('/deactivate', validate(deactivateDeviceSchema), asyncHandler(deactivateDeviceController));

export default router;

