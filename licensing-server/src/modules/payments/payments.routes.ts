import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler';
import { razorpayWebhookController } from './payments.controller';

const router = Router();

// Public webhook endpoint authenticated strictly via Razorpay raw-body HMAC signature
router.post('/webhook', asyncHandler(razorpayWebhookController));

export default router;

