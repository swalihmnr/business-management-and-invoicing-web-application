import { Router } from 'express';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env';
import prisma from '../../config/database';
import { asyncHandler } from '../../utils/asyncHandler';
import { ApiError } from '../../utils/ApiError';
import { ApiResponse } from '../../utils/ApiResponse';
import { validate } from '../../middleware/validate.middleware';
import { authenticate } from '../../middleware/auth.middleware';
import { auditLog } from '../../utils/auditLog';
import { authRateLimiter } from '../../middleware/rateLimiter';
import { meaningfulName } from '../../utils/validation';
import {
  checkRegistrationEmailAvailability,
  requestRegistrationEmailOtp,
  requestUserPasswordResetOtp,
  resetUserPasswordWithOtp,
  verifyRegistrationEmailOtp,
  verifyRegistrationProof,
  verifyUserPasswordResetOtp,
} from '../../services/passwordReset.service';

const router = Router();

// ─── Schemas ────────────────────────────────────────────────
const checkEmailSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email address'),
});

const requestRegistrationOtpSchema = z.object({
  name: meaningfulName(2, 100, 'Full name').optional(),
  email: z.string().trim().toLowerCase().email('Invalid email address'),
});

const verifyRegistrationOtpSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email address'),
  otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
});

const registerSchema = z
  .object({
    name: meaningfulName(2, 100, 'Full name'),
    businessName: meaningfulName(2, 200, 'Business name'),
    email: z.string().trim().toLowerCase().email('Invalid email address'),
    password: z.string().min(8, 'Password must be at least 8 characters').max(128),
    otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be a 6-digit code').optional(),
    verificationToken: z.string().trim().min(16).max(256).optional(),
    licensingAccessToken: z.string().trim().min(16).max(4096).optional(),
  })
  .refine((v) => Boolean(v.otp || v.verificationToken || v.licensingAccessToken), {
    message: 'Verify your email with a 6-digit OTP before creating your account',
    path: ['otp'],
  });

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email address'),
  password: z.string().min(1, 'Password is required'),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).max(128),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email address'),
});

const verifyResetOtpSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email address'),
  otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
});

const resetPasswordSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Invalid email address'),
    otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be a 6-digit code').optional(),
    resetToken: z.string().trim().min(16).max(256).optional(),
    newPassword: z.string().min(8, 'Password must be at least 8 characters').max(128),
  })
  .refine((v) => Boolean(v.otp || v.resetToken), {
    message: 'OTP or verification token is required',
    path: ['otp'],
  });

// ─── Helpers ─────────────────────────────────────────────────
function generateTokens(userId: string, businessId?: string) {
  const accessToken = jwt.sign({ userId, businessId }, env.JWT_SECRET, {
    expiresIn: '15m',
  });
  const refreshToken = jwt.sign({ userId }, env.JWT_SECRET, {
    expiresIn: '30d',
  });
  return { accessToken, refreshToken };
}

async function saveRefreshToken(userId: string, token: string) {
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  await prisma.refreshToken.create({ data: { userId, token, expiresAt } });
}

// ─── POST /auth/register/check-email & Pre-Registration OTP ───
router.post(
  '/register/check-email',
  authRateLimiter,
  validate(checkEmailSchema),
  asyncHandler(async (req, res) => {
    const result = await checkRegistrationEmailAvailability(req.body.email);
    res.json(ApiResponse.success('Email is available for registration', result));
  })
);

router.post(
  '/register/request-otp',
  authRateLimiter,
  validate(requestRegistrationOtpSchema),
  asyncHandler(async (req, res) => {
    const result = await requestRegistrationEmailOtp(req.body.email, req.body.name);
    res.json(
      ApiResponse.success(
        result.alreadyActive
          ? 'An active verification OTP already exists for this session timer'
          : 'Verification OTP sent to your email',
        result
      )
    );
  })
);

router.post(
  '/register/verify-otp',
  authRateLimiter,
  validate(verifyRegistrationOtpSchema),
  asyncHandler(async (req, res) => {
    const result = await verifyRegistrationEmailOtp(req.body.email, req.body.otp);
    res.json(ApiResponse.success('Email verified successfully', result));
  })
);

// ─── POST /auth/register ─────────────────────────────────────
router.post(
  '/register',
  authRateLimiter,
  validate(registerSchema),
  asyncHandler(async (req, res) => {
    const { name, businessName, email, password, otp, verificationToken, licensingAccessToken } = req.body;

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw ApiError.conflict('An account with this email already exists');
    }

    const proof = await verifyRegistrationProof({
      email,
      otp,
      verificationToken,
      licensingAccessToken,
    });

    const passwordHash = await bcrypt.hash(password, 12);

    const user = await prisma.$transaction(async (tx) => {
      const u = await tx.user.create({
        data: { name, email, passwordHash, role: 'ADMIN' },
      });
      await tx.business.create({
        data: {
          userId: u.id,
          name: businessName,
          invoicePrefix: 'INV',
          invoiceCounter: 0,
        },
      });
      if (proof.otpRecordId) {
        await tx.passwordResetOtp.update({
          where: { id: proof.otpRecordId },
          data: { consumedAt: new Date() },
        });
      }
      return u;
    });

    const business = await prisma.business.findUnique({ where: { userId: user.id } });
    const { accessToken, refreshToken } = generateTokens(user.id, business?.id);
    await saveRefreshToken(user.id, refreshToken);

    await auditLog({
      userId: user.id,
      businessId: business?.id,
      action: 'REGISTER',
      resourceType: 'User',
      resourceId: user.id,
      req,
    });

    res.status(201).json(
      ApiResponse.success('Account created successfully', {
        accessToken,
        refreshToken,
        user: { id: user.id, name: user.name, email: user.email, role: user.role },
        business: business ? { id: business.id, name: business.name } : null,
      })
    );
  })
);

// ─── POST /auth/login ────────────────────────────────────────
router.post(
  '/login',
  authRateLimiter,
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    const { email, password } = req.body;

    const user = await prisma.user.findUnique({
      where: { email },
      include: { business: { select: { id: true, name: true } } },
    });

    // Timing-safe: always hash even if user not found to prevent enumeration
    const dummyHash = '$2a$12$invalidhashfortimingnormalization00000000000000000000';
    const passwordMatch = await bcrypt.compare(
      password,
      user?.passwordHash ?? dummyHash
    );

    if (!user || !passwordMatch) {
      await auditLog({ action: 'LOGIN_FAILED', metadata: { email }, req });
      throw ApiError.unauthorized('Invalid email or password');
    }

    if (!user.isActive || user.isSuspended) {
      throw ApiError.forbidden('Your account has been deactivated or suspended');
    }

    // Update last login
    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    const { accessToken, refreshToken } = generateTokens(user.id, user.business?.id);
    await saveRefreshToken(user.id, refreshToken);

    await auditLog({
      userId: user.id,
      businessId: user.business?.id,
      action: 'LOGIN',
      req,
    });

    res.json(
      ApiResponse.success('Signed in successfully', {
        accessToken,
        refreshToken,
        user: { id: user.id, name: user.name, email: user.email, role: user.role },
        business: user.business,
      })
    );
  })
);

// ─── POST /auth/refresh ──────────────────────────────────────
router.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const { refreshToken } = req.body;
    if (!refreshToken) throw ApiError.unauthorized('Refresh token required');

    let payload: { userId: string };
    try {
      payload = jwt.verify(refreshToken, env.JWT_SECRET) as { userId: string };
    } catch {
      throw ApiError.unauthorized('Invalid or expired refresh token');
    }

    const stored = await prisma.refreshToken.findUnique({ where: { token: refreshToken } });
    if (!stored || stored.revokedAt || stored.expiresAt < new Date()) {
      throw ApiError.unauthorized('Refresh token has been revoked or expired');
    }

    // Rotate: revoke old, issue new
    await prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    });

    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
      include: { business: { select: { id: true, name: true } } },
    });
    if (!user || !user.isActive) throw ApiError.unauthorized('Account not found or deactivated');

    const { accessToken, refreshToken: newRefresh } = generateTokens(user.id, user.business?.id);
    await saveRefreshToken(user.id, newRefresh);

    res.json(ApiResponse.success('Token refreshed', { accessToken, refreshToken: newRefresh }));
  })
);

// ─── POST /auth/logout ──────────────────────────────────────
router.post(
  '/logout',
  authenticate,
  asyncHandler(async (req, res) => {
    const { refreshToken } = req.body;
    if (refreshToken) {
      await prisma.refreshToken.updateMany({
        where: { token: refreshToken, userId: req.user!.id },
        data: { revokedAt: new Date() },
      });
    }
    await auditLog({ userId: req.user!.id, businessId: req.user!.businessId, action: 'LOGOUT', req });
    res.json(ApiResponse.success('Signed out successfully', null));
  })
);

// ─── GET /auth/me ────────────────────────────────────────────
router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        isActive: true,
        isSuspended: true,
        lastLoginAt: true,
        createdAt: true,
        updatedAt: true,
        business: true,
      },
    });
    if (!user) throw ApiError.notFound('User not found');
    res.json(ApiResponse.success('User profile', user));
  })
);

// ─── POST /auth/change-password ──────────────────────────────
router.post(
  '/change-password',
  authenticate,
  validate(changePasswordSchema),
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = req.body;
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) throw ApiError.notFound('User not found');

    const valid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!valid) throw ApiError.unauthorized('Current password is incorrect');

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash } });

    // Revoke all refresh tokens for security
    await prisma.refreshToken.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await auditLog({ userId: user.id, businessId: req.user!.businessId, action: 'PASSWORD_CHANGED', req });
    res.json(ApiResponse.success('Password changed successfully', null));
  })
);

// ─── POST /auth/forgot-password ──────────────────────────────
router.post(
  '/forgot-password',
  authRateLimiter,
  validate(forgotPasswordSchema),
  asyncHandler(async (req, res) => {
    const result = await requestUserPasswordResetOtp(req.body.email);
    res.json(
      ApiResponse.success(
        result.alreadyActive
          ? 'An active OTP already exists for this session timer'
          : 'Password reset OTP sent',
        result
      )
    );
  })
);

// ─── POST /auth/verify-reset-otp ─────────────────────────────
router.post(
  '/verify-reset-otp',
  authRateLimiter,
  validate(verifyResetOtpSchema),
  asyncHandler(async (req, res) => {
    const result = await verifyUserPasswordResetOtp(req.body.email, req.body.otp);
    res.json(ApiResponse.success('OTP verified successfully', result));
  })
);

// ─── POST /auth/reset-password ───────────────────────────────
router.post(
  '/reset-password',
  authRateLimiter,
  validate(resetPasswordSchema),
  asyncHandler(async (req, res) => {
    const result = await resetUserPasswordWithOtp({
      email: req.body.email,
      otp: req.body.otp,
      resetToken: req.body.resetToken,
      newPassword: req.body.newPassword,
    });
    await auditLog({ userId: result.userId, action: 'PASSWORD_RESET', req });
    res.json(ApiResponse.success('Password reset successfully', { reset: true }));
  })
);

export default router;

