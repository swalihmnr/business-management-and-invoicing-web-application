import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import prisma from '../config/database';
import { env } from '../config/env';
import { ApiError } from '../utils/ApiError';
import { sendEmailVerificationOtpEmail, sendPasswordResetOtpEmail } from '../utils/mailer';

const PASSWORD_RESET_OTP_TTL_MS = 5 * 60 * 1000;
const PASSWORD_RESET_RESEND_COOLDOWN_MS = 60 * 1000;

export type BackendOtpDispatcher = (payload: {
  to: string;
  recipientName: string;
  otp: string;
  expiresMinutes: number;
}) => Promise<{ delivered: boolean; mode: 'smtp' | 'dev_preview' }>;

let backendOtpDispatcher: BackendOtpDispatcher = sendPasswordResetOtpEmail;
let backendRegistrationOtpDispatcher: BackendOtpDispatcher = sendEmailVerificationOtpEmail;

export function setBackendOtpDispatcher(fn: BackendOtpDispatcher): void {
  backendOtpDispatcher = fn;
}

export function setBackendRegistrationOtpDispatcher(fn: BackendOtpDispatcher): void {
  backendRegistrationOtpDispatcher = fn;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

export async function requestUserPasswordResetOtp(emailInput: string) {
  const email = emailInput.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    throw ApiError.notFound('No account found with this email address');
  }
  if (!user.isActive || user.isSuspended) {
    throw ApiError.forbidden('Your account has been deactivated or suspended');
  }

  const now = new Date();
  const activeOtp = await prisma.passwordResetOtp.findFirst({
    where: {
      email,
      purpose: 'password_reset',
      consumedAt: null,
      expiresAt: { gt: now },
    },
    orderBy: { createdAt: 'desc' },
  });

  // Never restart session timer while cooldown is active
  if (activeOtp && activeOtp.resendAvailableAt > now) {
    return {
      email,
      expiresAt: activeOtp.expiresAt.toISOString(),
      resendAvailableAt: activeOtp.resendAvailableAt.toISOString(),
      serverNow: now.toISOString(),
      alreadyActive: true,
      deliveryMode: 'dev_preview' as const,
    };
  }

  await prisma.passwordResetOtp.updateMany({
    where: { email, purpose: 'password_reset', consumedAt: null },
    data: { consumedAt: now },
  });

  const otp = String(crypto.randomInt(100000, 1000000));
  const expiresAt = new Date(now.getTime() + PASSWORD_RESET_OTP_TTL_MS);
  const resendAvailableAt = new Date(now.getTime() + PASSWORD_RESET_RESEND_COOLDOWN_MS);

  await prisma.passwordResetOtp.create({
    data: {
      email,
      purpose: 'password_reset',
      otpHash: sha256Hex(otp),
      attempts: 0,
      maxAttempts: 5,
      expiresAt,
      resendAvailableAt,
    },
  });

  const delivery = await backendOtpDispatcher({
    to: user.email,
    recipientName: user.name,
    otp,
    expiresMinutes: 5,
  });

  return {
    email,
    expiresAt: expiresAt.toISOString(),
    resendAvailableAt: resendAvailableAt.toISOString(),
    serverNow: now.toISOString(),
    alreadyActive: false,
    deliveryMode: delivery.mode,
    ...(delivery.mode === 'dev_preview' && process.env['NODE_ENV'] === 'development'
      ? { devOtp: otp }
      : {}),
  };
}

export async function verifyUserPasswordResetOtp(emailInput: string, otpInput: string) {
  const email = emailInput.trim().toLowerCase();
  const now = new Date();
  const record = await prisma.passwordResetOtp.findFirst({
    where: { email, purpose: 'password_reset', consumedAt: null },
    orderBy: { createdAt: 'desc' },
  });

  if (!record || record.expiresAt <= now) {
    throw ApiError.badRequest('OTP has expired or was not requested. Please request a new OTP.');
  }

  if (record.attempts >= record.maxAttempts) {
    await prisma.passwordResetOtp.update({
      where: { id: record.id },
      data: { consumedAt: now },
    });
    throw ApiError.badRequest('Too many invalid OTP attempts. Please request a new OTP.');
  }

  const submittedHash = sha256Hex(otpInput.trim());
  if (!timingSafeHexEqual(record.otpHash, submittedHash)) {
    const nextAttempts = record.attempts + 1;
    await prisma.passwordResetOtp.update({
      where: { id: record.id },
      data: {
        attempts: nextAttempts,
        ...(nextAttempts >= record.maxAttempts ? { consumedAt: now } : {}),
      },
    });
    const left = Math.max(0, record.maxAttempts - nextAttempts);
    throw ApiError.badRequest(
      left > 0
        ? `Invalid OTP. ${left} attempt(s) remaining.`
        : 'Too many invalid OTP attempts. Please request a new OTP.'
    );
  }

  const resetToken = crypto.randomBytes(32).toString('hex');
  await prisma.passwordResetOtp.update({
    where: { id: record.id },
    data: {
      verifiedAt: now,
      resetTokenHash: sha256Hex(resetToken),
    },
  });

  return {
    verified: true,
    email,
    resetToken,
    expiresAt: record.expiresAt.toISOString(),
  };
}

export async function resetUserPasswordWithOtp(input: {
  email: string;
  otp?: string;
  resetToken?: string;
  newPassword: string;
}) {
  const email = input.email.trim().toLowerCase();
  const now = new Date();
  const record = await prisma.passwordResetOtp.findFirst({
    where: { email, purpose: 'password_reset', consumedAt: null },
    orderBy: { createdAt: 'desc' },
  });

  if (!record || record.expiresAt <= now) {
    throw ApiError.badRequest('OTP session expired. Please request a new OTP.');
  }

  let matched = false;
  if (input.resetToken && record.resetTokenHash) {
    matched = timingSafeHexEqual(record.resetTokenHash, sha256Hex(input.resetToken.trim()));
  } else if (input.otp) {
    matched = timingSafeHexEqual(record.otpHash, sha256Hex(input.otp.trim()));
  }

  if (!matched) {
    throw ApiError.badRequest('Invalid or unverified OTP session');
  }

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) throw ApiError.notFound('Account not found');
  if (!user.isActive || user.isSuspended) {
    throw ApiError.forbidden('Your account has been deactivated or suspended');
  }

  const passwordHash = await bcrypt.hash(input.newPassword, 12);

  await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data: { passwordHash },
    }),
    prisma.passwordResetOtp.update({
      where: { id: record.id },
      data: { consumedAt: now },
    }),
    prisma.refreshToken.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: now },
    }),
  ]);

  return { userId: user.id, reset: true };
}

export async function checkRegistrationEmailAvailability(emailInput: string) {
  const email = emailInput.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    throw ApiError.conflict('An account with this email already exists');
  }
  return { available: true, email };
}

export async function requestRegistrationEmailOtp(emailInput: string, nameInput?: string) {
  const email = emailInput.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    throw ApiError.conflict('An account with this email already exists');
  }

  const now = new Date();
  const activeOtp = await prisma.passwordResetOtp.findFirst({
    where: {
      email,
      purpose: 'register',
      consumedAt: null,
      expiresAt: { gt: now },
    },
    orderBy: { createdAt: 'desc' },
  });

  if (activeOtp && activeOtp.resendAvailableAt > now) {
    return {
      email,
      expiresAt: activeOtp.expiresAt.toISOString(),
      resendAvailableAt: activeOtp.resendAvailableAt.toISOString(),
      serverNow: now.toISOString(),
      alreadyActive: true,
      deliveryMode: 'dev_preview' as const,
    };
  }

  await prisma.passwordResetOtp.updateMany({
    where: { email, purpose: 'register', consumedAt: null },
    data: { consumedAt: now },
  });

  const otp = String(crypto.randomInt(100000, 1000000));
  const expiresAt = new Date(now.getTime() + PASSWORD_RESET_OTP_TTL_MS);
  const resendAvailableAt = new Date(now.getTime() + PASSWORD_RESET_RESEND_COOLDOWN_MS);

  await prisma.passwordResetOtp.create({
    data: {
      email,
      purpose: 'register',
      otpHash: sha256Hex(otp),
      attempts: 0,
      maxAttempts: 5,
      expiresAt,
      resendAvailableAt,
    },
  });

  const delivery = await backendRegistrationOtpDispatcher({
    to: email,
    recipientName: nameInput?.trim() || 'there',
    otp,
    expiresMinutes: 5,
  });

  return {
    email,
    expiresAt: expiresAt.toISOString(),
    resendAvailableAt: resendAvailableAt.toISOString(),
    serverNow: now.toISOString(),
    alreadyActive: false,
    deliveryMode: delivery.mode,
    ...(delivery.mode === 'dev_preview' && process.env['NODE_ENV'] === 'development'
      ? { devOtp: otp }
      : {}),
  };
}

export async function verifyRegistrationEmailOtp(emailInput: string, otpInput: string) {
  const email = emailInput.trim().toLowerCase();
  const now = new Date();
  const record = await prisma.passwordResetOtp.findFirst({
    where: { email, purpose: 'register', consumedAt: null },
    orderBy: { createdAt: 'desc' },
  });

  if (!record || record.expiresAt <= now) {
    throw ApiError.badRequest('Verification OTP has expired or was not requested. Please request a new OTP.');
  }

  if (record.attempts >= record.maxAttempts) {
    await prisma.passwordResetOtp.update({
      where: { id: record.id },
      data: { consumedAt: now },
    });
    throw ApiError.badRequest('Too many invalid OTP attempts. Please request a new OTP.');
  }

  const submittedHash = sha256Hex(otpInput.trim());
  if (!timingSafeHexEqual(record.otpHash, submittedHash)) {
    const nextAttempts = record.attempts + 1;
    await prisma.passwordResetOtp.update({
      where: { id: record.id },
      data: {
        attempts: nextAttempts,
        ...(nextAttempts >= record.maxAttempts ? { consumedAt: now } : {}),
      },
    });
    const left = Math.max(0, record.maxAttempts - nextAttempts);
    throw ApiError.badRequest(
      left > 0
        ? `Invalid OTP. ${left} attempt(s) remaining.`
        : 'Too many invalid OTP attempts. Please request a new OTP.'
    );
  }

  const verificationToken = crypto.randomBytes(32).toString('hex');
  await prisma.passwordResetOtp.update({
    where: { id: record.id },
    data: {
      verifiedAt: now,
      resetTokenHash: sha256Hex(verificationToken),
    },
  });

  return {
    verified: true,
    email,
    verificationToken,
    expiresAt: record.expiresAt.toISOString(),
  };
}

export async function verifyRegistrationProof(input: {
  email: string;
  otp?: string;
  verificationToken?: string;
  licensingAccessToken?: string;
}): Promise<{ otpRecordId?: string; verifiedVia: 'licensing' | 'backend_otp' }> {
  const email = input.email.trim().toLowerCase();

  if (input.licensingAccessToken) {
    const baseUrl = env.LICENSING_API_URL.replace(/\/+$/, '');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const res = await fetch(`${baseUrl}/customers/me`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${input.licensingAccessToken}`,
          'Content-Type': 'application/json',
        },
        signal: controller.signal,
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: {
          email?: string;
          emailVerified?: boolean;
          customer?: { email?: string; emailVerified?: boolean };
        };
      } | null;

      const customer = json?.data?.customer ?? json?.data;
      if (
        res.ok &&
        json?.success &&
        customer?.email?.trim().toLowerCase() === email &&
        customer.emailVerified === true
      ) {
        return { verifiedVia: 'licensing' };
      }
    } catch {
      // Fall through to backend OTP check if provided, otherwise reject below
    } finally {
      clearTimeout(timer);
    }
  }

  const now = new Date();
  const record = await prisma.passwordResetOtp.findFirst({
    where: { email, purpose: 'register', consumedAt: null },
    orderBy: { createdAt: 'desc' },
  });

  if (!record || record.expiresAt <= now) {
    throw ApiError.badRequest('Verify your email with a 6-digit OTP before creating your account.');
  }

  let matched = false;
  if (input.verificationToken && record.resetTokenHash) {
    matched = timingSafeHexEqual(record.resetTokenHash, sha256Hex(input.verificationToken.trim()));
  } else if (input.otp) {
    matched = timingSafeHexEqual(record.otpHash, sha256Hex(input.otp.trim()));
  }

  if (!matched) {
    throw ApiError.badRequest('Invalid or unverified email OTP. Please verify your email first.');
  }

  return { verifiedVia: 'backend_otp', otpRecordId: record.id };
}

