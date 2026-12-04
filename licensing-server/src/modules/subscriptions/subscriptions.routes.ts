import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler';
import { authenticate } from '../../middleware/authentication';
import { validate } from '../../middleware/validation';
import {
  cancelMySubscriptionController,
  checkoutSubscriptionController,
  getMySubscriptionController,
  paymentModeController,
  requestApprovalController,
} from './subscriptions.controller';
import {
  cancelSubscriptionSchema,
  checkoutSubscriptionSchema,
  requestApprovalSchema,
} from './subscriptions.schema';

const router = Router();

router.get('/payment-mode', asyncHandler(paymentModeController));

router.use(authenticate);
router.get('/me', asyncHandler(getMySubscriptionController));
router.post('/request-approval', validate(requestApprovalSchema), asyncHandler(requestApprovalController));
router.post('/checkout', validate(checkoutSubscriptionSchema), asyncHandler(checkoutSubscriptionController));
router.post('/cancel', validate(cancelSubscriptionSchema), asyncHandler(cancelMySubscriptionController));

export default router;

