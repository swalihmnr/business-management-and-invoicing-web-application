import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler';
import { validate } from '../../middleware/validation';
import { authenticate } from '../../middleware/authentication';
import { authRateLimiter } from '../../middleware/rateLimiter';
import {
  forgotPasswordController,
  loginController,
  logoutController,
  refreshController,
  registerController,
  requestRegistrationOtpController,
  resendVerificationController,
  resetPasswordController,
  verifyEmailController,
  verifyRegistrationOtpController,
  verifyResetOtpController,
} from './auth.controller';
import {
  forgotPasswordSchema,
  loginSchema,
  logoutSchema,
  refreshSchema,
  registerSchema,
  requestRegistrationOtpSchema,
  resetPasswordSchema,
  verifyEmailSchema,
  verifyRegistrationOtpSchema,
  verifyResetOtpSchema,
} from './auth.schema';

const router = Router();

router.post('/register/request-otp', authRateLimiter, validate(requestRegistrationOtpSchema), asyncHandler(requestRegistrationOtpController));
router.post('/register/verify-otp', authRateLimiter, validate(verifyRegistrationOtpSchema), asyncHandler(verifyRegistrationOtpController));
router.post('/register', authRateLimiter, validate(registerSchema), asyncHandler(registerController));
router.post('/login', authRateLimiter, validate(loginSchema), asyncHandler(loginController));
router.post('/verify-email', authRateLimiter, validate(verifyEmailSchema), asyncHandler(verifyEmailController));
router.post('/resend-verification', authenticate, authRateLimiter, asyncHandler(resendVerificationController));
router.post('/forgot-password', authRateLimiter, validate(forgotPasswordSchema), asyncHandler(forgotPasswordController));
router.post('/verify-reset-otp', authRateLimiter, validate(verifyResetOtpSchema), asyncHandler(verifyResetOtpController));
router.post('/reset-password', authRateLimiter, validate(resetPasswordSchema), asyncHandler(resetPasswordController));
router.post('/refresh', validate(refreshSchema), asyncHandler(refreshController));
router.post('/logout', authenticate, validate(logoutSchema), asyncHandler(logoutController));

export default router;

