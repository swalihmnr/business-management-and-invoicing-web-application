import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler';
import { authenticate, requireVerifiedEmail } from '../../middleware/authentication';
import { validate } from '../../middleware/validation';
import { authRateLimiter } from '../../middleware/rateLimiter';
import { activateTrialController, trialStatusController } from './trials.controller';
import { activateTrialSchema } from './trials.schema';

const router = Router();

router.use(authenticate);

router.get('/status', asyncHandler(trialStatusController));
router.post(
  '/activate',
  requireVerifiedEmail,
  authRateLimiter,
  validate(activateTrialSchema),
  asyncHandler(activateTrialController)
);

export default router;

