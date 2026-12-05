import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import type mongoose from 'mongoose';
import { Customer, ICustomer } from '../models/Customer';
import { RefreshSession } from '../models/RefreshSession';
import { AuditLog } from '../models/AuditLog';
import { PasswordResetOtp } from '../models/PasswordResetOtp';
import { ApiError } from '../utils/ApiError';
import { logger } from '../utils/logger';
import { sendEmailVerificationOtpEmail, sendPasswordResetOtpEmail } from '../utils/mailer';
import {
  generateOpaqueToken,
  sha256Hex,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../utils/tokens';

export type VerificationDispatcher = (payload: {
  customerId: string;
  email: string;
  token: string;
  expiresAt: Date;
}) => Promise<void> | void;

let verificationDispatcher: VerificationDispatcher = ({ customerId, email, token, expiresAt }) => {
  // Never log tokens in production; in dev/test log only structured delivery notice via hook
  if (process.env['NODE_ENV'] === 'development') {
    logger.debug({ customerId, email, token, expiresAt }, 'Dev email verification token dispatched');
  } else {
    logger.info({ customerId, expiresAt }, 'Email verification token queued for delivery');
  }
};

export function setVerificationDispatcher(fn: VerificationDispatcher): void {
  verificationDispatcher = fn;
}

export type PasswordResetOtpDispatcher = (payload: {
  to: string;
  recipientName: string;
  otp: string;
  expiresMinutes: number;
}) => Promise<{ delivered: boolean; mode: 'smtp' | 'dev_preview' }>;

let passwordResetOtpDispatcher: PasswordResetOtpDispatcher = sendPasswordResetOtpEmail;
let registrationOtpDispatcher: PasswordResetOtpDispatcher = sendEmailVerificationOtpEmail;

export function setPasswordResetOtpDispatcher(fn: PasswordResetOtpDispatcher): void {
  passwordResetOtpDispatcher = fn;
}

export function setRegistrationOtpDispatcher(fn: PasswordResetOtpDispatcher): void {
  registrationOtpDispatcher = fn;
}

const DUMMY_BCRYPT_HASH =
  '$2a$12$invalidhashfortimingnormalization00000000000000000000';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface SanitizedCustomer {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  accountStatus: string;
  suspensionReason?: string;
  role: string;
  lastLoginAt?: Date;
  createdAt: Date;
}

export function sanitizeCustomer(customer: ICustomer): SanitizedCustomer {
  return {
    id: String(customer._id),
    name: customer.name,
    email: customer.email,
    emailVerified: customer.emailVerified,
    accountStatus: customer.accountStatus,
    suspensionReason: customer.suspensionReason,
    role: customer.role,
    lastLoginAt: customer.lastLoginAt,
    createdAt: customer.createdAt,
  };
}

async function issueSessionTokens(
  customer: ICustomer,
  meta: { userAgent?: string; ipAddress?: string; familyId?: string }
): Promise<AuthTokens> {
  const familyId = meta.familyId ?? crypto.randomUUID();
  const accessToken = signAccessToken({
    sub: String(customer._id),
    role: customer.role,
    email: customer.email,
  });
  const { token: refreshToken, jti } = signRefreshToken(String(customer._id), familyId);

  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  await RefreshSession.create({
    customerId: customer._id,
    familyId,
    jti,
    tokenHash: sha256Hex(refreshToken),
    expiresAt,
    userAgent: meta.userAgent,
    ipAddress: meta.ipAddress,
  });

  return { accessToken, refreshToken };
}

async function verifyOtpCode(input: {
  email: string;
  otp: string;
  purpose: 'password_reset' | 'register';
  auditAction: string;
  ipAddress?: string;
  correlationId?: string;
}): Promise<{
  verified: boolean;
  email: string;
  token: string;
  expiresAt: string;
}> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const now = new Date();
  const record = await PasswordResetOtp.findOne({
    email: normalizedEmail,
    ...(input.purpose === 'register' ? { purpose: 'register' } : { purpose: { $ne: 'register' } }),
    consumedAt: null,
  }).sort({ createdAt: -1 });

  if (!record || record.expiresAt <= now) {
    throw ApiError.badRequest(
      'OTP has expired or was not requested. Please request a new OTP.',
      undefined,
      'OTP_EXPIRED'
    );
  }

  if (record.attempts >= record.maxAttempts) {
    record.consumedAt = now;
    await record.save();
    throw ApiError.badRequest(
      'Too many invalid OTP attempts. Please request a new OTP after cooldown.',
      undefined,
      'OTP_MAX_ATTEMPTS'
    );
  }

  const submittedHash = sha256Hex(input.otp.trim());
  const validOtp =
    record.otpHash.length === submittedHash.length &&
    crypto.timingSafeEqual(Buffer.from(record.otpHash, 'hex'), Buffer.from(submittedHash, 'hex'));

  if (!validOtp) {
    record.attempts += 1;
    if (record.attempts >= record.maxAttempts) {
      record.consumedAt = now;
    }
    await record.save();
    const left = Math.max(0, record.maxAttempts - record.attempts);
    throw ApiError.badRequest(
      left > 0
        ? `Invalid OTP. ${left} attempt(s) remaining.`
        : 'Too many invalid OTP attempts. Please request a new OTP.',
      undefined,
      'INVALID_OTP'
    );
  }

  const token = generateOpaqueToken(32);
  record.verifiedAt = now;
  record.resetTokenHash = sha256Hex(token);
  await record.save();

  await AuditLog.create({
    ...(record.customerId ? { customerId: record.customerId } : {}),
    action: input.auditAction,
    entityType: 'Customer',
    entityId: record.customerId ? String(record.customerId) : normalizedEmail,
    correlationId: input.correlationId,
    ipAddress: input.ipAddress,
  });

  return {
    verified: true,
    email: normalizedEmail,
    token,
    expiresAt: record.expiresAt.toISOString(),
  };
}

async function issueAndSendOtp(input: {
  email: string;
  recipientName: string;
  purpose: 'register' | 'password_reset';
  customerId?: mongoose.Types.ObjectId;
  auditAction: string;
  dispatcher: PasswordResetOtpDispatcher;
  ipAddress?: string;
  correlationId?: string;
}): Promise<{
  email: string;
  expiresAt: string;
  resendAvailableAt: string;
  serverNow: string;
  alreadyActive: boolean;
  deliveryMode: 'smtp' | 'dev_preview';
  devOtp?: string;
}> {
  const now = new Date();
  const activeOtp = await PasswordResetOtp.findOne({
    email: input.email,
    purpose: input.purpose === 'register' ? 'register' : { $ne: 'register' },
    consumedAt: null,
    expiresAt: { $gt: now },
  }).sort({ createdAt: -1 });

  if (activeOtp && activeOtp.resendAvailableAt > now) {
    return {
      email: input.email,
      expiresAt: activeOtp.expiresAt.toISOString(),
      resendAvailableAt: activeOtp.resendAvailableAt.toISOString(),
      serverNow: now.toISOString(),
      alreadyActive: true,
      deliveryMode: 'dev_preview',
    };
  }

  await PasswordResetOtp.updateMany(
    {
      email: input.email,
      purpose: input.purpose === 'register' ? 'register' : { $ne: 'register' },
      consumedAt: null,
    },
    { $set: { consumedAt: now } }
  );

  const otp = String(crypto.randomInt(100000, 1000000));
  const expiresAt = new Date(now.getTime() + PASSWORD_RESET_OTP_TTL_MS);
  const resendAvailableAt = new Date(now.getTime() + PASSWORD_RESET_RESEND_COOLDOWN_MS);

  const createdOtp = await PasswordResetOtp.create({
    ...(input.customerId ? { customerId: input.customerId } : {}),
    email: input.email,
    purpose: input.purpose,
    otpHash: sha256Hex(otp),
    attempts: 0,
    maxAttempts: 5,
    expiresAt,
    resendAvailableAt,
  });

  let delivery: { delivered: boolean; mode: 'smtp' | 'dev_preview' };
  try {
    delivery = await input.dispatcher({
      to: input.email,
      recipientName: input.recipientName,
      otp,
      expiresMinutes: 5,
    });
  } catch (err) {
    // Mark undelivered OTP consumed immediately so user can retry without phantom 60s lock
    createdOtp.consumedAt = new Date();
    await createdOtp.save().catch(() => {});
    logger.error(
      {
        err: err instanceof Error ? err.message : String(err),
        email: input.email,
        purpose: input.purpose,
        correlationId: input.correlationId,
      },
      'OTP email delivery failed'
    );
    throw new ApiError(
      502,
      'Unable to deliver verification email right now. Please try again shortly.',
      'EMAIL_DELIVERY_FAILED'
    );
  }

  await AuditLog.create({
    ...(input.customerId ? { customerId: input.customerId } : {}),
    action: input.auditAction,
    entityType: 'Customer',
    entityId: input.customerId ? String(input.customerId) : input.email,
    metadata: { deliveryMode: delivery.mode },
    correlationId: input.correlationId,
    ipAddress: input.ipAddress,
  });

  return {
    email: input.email,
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

export async function requestRegistrationOtp(input: {
  email: string;
  name?: string;
  ipAddress?: string;
  correlationId?: string;
}): Promise<{
  email: string;
  expiresAt: string;
  resendAvailableAt: string;
  serverNow: string;
  alreadyActive: boolean;
  deliveryMode: 'smtp' | 'dev_preview';
  devOtp?: string;
}> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const existing = await Customer.findOne({ email: normalizedEmail });
  if (existing && existing.accountStatus !== 'deleted') {
    if (existing.accountStatus === 'suspended') {
      throw ApiError.forbidden(
        existing.suspensionReason?.trim() || 'Account is suspended or disabled',
        'ACCOUNT_DISABLED'
      );
    }
    if (existing.emailVerified) {
      throw ApiError.conflict('An account with this email already exists', 'EMAIL_EXISTS');
    }
  }

  return issueAndSendOtp({
    email: normalizedEmail,
    recipientName: input.name?.trim() || 'there',
    purpose: 'register',
    auditAction: 'REGISTRATION_OTP_REQUESTED',
    dispatcher: registrationOtpDispatcher,
    ipAddress: input.ipAddress,
    correlationId: input.correlationId,
  });
}

export async function verifyRegistrationOtp(input: {
  email: string;
  otp: string;
  ipAddress?: string;
  correlationId?: string;
}): Promise<{
  verified: boolean;
  email: string;
  verificationToken: string;
  expiresAt: string;
}> {
  const res = await verifyOtpCode({
    ...input,
    purpose: 'register',
    auditAction: 'REGISTRATION_OTP_VERIFIED',
  });
  return {
    verified: res.verified,
    email: res.email,
    verificationToken: res.token,
    expiresAt: res.expiresAt,
  };
}

export async function registerCustomer(input: {
  name: string;
  email: string;
  password: string;
  otp?: string;
  verificationToken?: string;
  ipAddress?: string;
  userAgent?: string;
  correlationId?: string;
}): Promise<{ customer: SanitizedCustomer; tokens: AuthTokens }> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const existing = await Customer.findOne({ email: normalizedEmail });
  if (
    existing &&
    existing.accountStatus !== 'deleted' &&
    (existing.emailVerified || existing.accountStatus !== 'pending_verification')
  ) {
    throw ApiError.conflict('An account with this email already exists', 'EMAIL_EXISTS');
  }

  const now = new Date();
  const record = await PasswordResetOtp.findOne({
    email: normalizedEmail,
    purpose: 'register',
    consumedAt: null,
  }).sort({ createdAt: -1 });

  if (!record || record.expiresAt <= now) {
    throw ApiError.badRequest(
      'Verify your email with a valid OTP before creating an account.',
      undefined,
      'EMAIL_VERIFICATION_REQUIRED'
    );
  }

  if (record.attempts >= record.maxAttempts) {
    record.consumedAt = now;
    await record.save();
    throw ApiError.badRequest(
      'Too many invalid OTP attempts. Please request a new OTP.',
      undefined,
      'OTP_MAX_ATTEMPTS'
    );
  }

  let matched = false;
  if (input.verificationToken && record.resetTokenHash) {
    const subTokenHash = sha256Hex(input.verificationToken.trim());
    matched =
      record.resetTokenHash.length === subTokenHash.length &&
      crypto.timingSafeEqual(Buffer.from(record.resetTokenHash, 'hex'), Buffer.from(subTokenHash, 'hex'));
  } else if (input.otp) {
    const subOtpHash = sha256Hex(input.otp.trim());
    matched =
      record.otpHash.length === subOtpHash.length &&
      crypto.timingSafeEqual(Buffer.from(record.otpHash, 'hex'), Buffer.from(subOtpHash, 'hex'));
  }

  if (!matched) {
    if (input.otp) {
      record.attempts += 1;
      if (record.attempts >= record.maxAttempts) {
        record.consumedAt = now;
      }
      await record.save();
    }
    throw ApiError.badRequest(
      'Invalid or unverified email OTP. Please verify your email first.',
      undefined,
      'INVALID_OTP'
    );
  }

  const passwordHash = await bcrypt.hash(input.password, 12);

  let customer: ICustomer;
  if (existing) {
    existing.name = input.name.trim();
    existing.passwordHash = passwordHash;
    existing.emailVerified = true;
    existing.accountStatus = 'active';
    existing.suspensionReason = undefined;
    existing.suspendedAt = undefined;
    existing.emailVerificationTokenHash = undefined;
    existing.emailVerificationExpiresAt = undefined;
    await existing.save();
    customer = existing;
  } else {
    customer = await Customer.create({
      name: input.name.trim(),
      email: normalizedEmail,
      passwordHash,
      emailVerified: true,
      accountStatus: 'active',
      role: 'customer',
    });
  }

  record.verifiedAt = record.verifiedAt ?? now;
  record.consumedAt = now;
  record.customerId = customer._id as mongoose.Types.ObjectId;
  await record.save();

  const tokens = await issueSessionTokens(customer, {
    ipAddress: input.ipAddress,
    userAgent: input.userAgent,
  });

  await AuditLog.create({
    customerId: customer._id,
    action: 'CUSTOMER_REGISTERED',
    entityType: 'Customer',
    entityId: String(customer._id),
    correlationId: input.correlationId,
    ipAddress: input.ipAddress,
  });
  await AuditLog.create({
    customerId: customer._id,
    action: 'EMAIL_VERIFIED',
    entityType: 'Customer',
    entityId: String(customer._id),
    correlationId: input.correlationId,
    ipAddress: input.ipAddress,
  });

  return {
    customer: sanitizeCustomer(customer),
    tokens,
  };
}

export async function loginCustomer(input: {
  email: string;
  password: string;
  ipAddress?: string;
  userAgent?: string;
  correlationId?: string;
}): Promise<{ customer: SanitizedCustomer; tokens: AuthTokens }> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const customer = await Customer.findOne({ email: normalizedEmail }).select('+passwordHash');

  const passwordValid = await bcrypt.compare(
    input.password,
    customer?.passwordHash ?? DUMMY_BCRYPT_HASH
  );

  if (!customer || !passwordValid) {
    await AuditLog.create({
      action: 'CUSTOMER_LOGIN_FAILED',
      entityType: 'Customer',
      metadata: { email: normalizedEmail },
      correlationId: input.correlationId,
      ipAddress: input.ipAddress,
    });
    throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  if (customer.accountStatus === 'suspended' || customer.accountStatus === 'deleted') {
    throw ApiError.forbidden(
      customer.suspensionReason?.trim() || 'Account is suspended or disabled',
      'ACCOUNT_DISABLED'
    );
  }

  customer.lastLoginAt = new Date();
  await customer.save();

  const tokens = await issueSessionTokens(customer, {
    ipAddress: input.ipAddress,
    userAgent: input.userAgent,
  });

  await AuditLog.create({
    customerId: customer._id,
    action: 'CUSTOMER_LOGGED_IN',
    entityType: 'Customer',
    entityId: String(customer._id),
    correlationId: input.correlationId,
    ipAddress: input.ipAddress,
  });

  return {
    customer: sanitizeCustomer(customer),
    tokens,
  };
}

export async function refreshSession(input: {
  refreshToken: string;
  ipAddress?: string;
  userAgent?: string;
}): Promise<AuthTokens> {
  let payload;
  try {
    payload = verifyRefreshToken(input.refreshToken);
  } catch {
    throw ApiError.unauthorized('Invalid or expired refresh token', 'INVALID_REFRESH_TOKEN');
  }

  const tokenHash = sha256Hex(input.refreshToken);
  const existingSession = await RefreshSession.findOne({ tokenHash });

  if (!existingSession) {
    throw ApiError.unauthorized('Refresh session not found', 'INVALID_REFRESH_TOKEN');
  }

  // Reuse detection: if an already-revoked refresh token is replayed, revoke the entire token family
  if (existingSession.revokedAt) {
    await RefreshSession.updateMany(
      { familyId: existingSession.familyId, revokedAt: { $exists: false } },
      { $set: { revokedAt: new Date() } }
    );
    throw ApiError.unauthorized('Refresh token reuse detected; session family revoked', 'TOKEN_REUSE_DETECTED');
  }

  if (existingSession.expiresAt < new Date()) {
    throw ApiError.unauthorized('Refresh token has expired', 'REFRESH_EXPIRED');
  }

  const customer = await Customer.findById(payload.sub);
  if (!customer || customer.accountStatus === 'suspended' || customer.accountStatus === 'deleted') {
    throw ApiError.unauthorized('Account not found or disabled', 'ACCOUNT_DISABLED');
  }

  const newTokens = await issueSessionTokens(customer, {
    ipAddress: input.ipAddress,
    userAgent: input.userAgent,
    familyId: existingSession.familyId,
  });

  const rotatedPayload = verifyRefreshToken(newTokens.refreshToken);
  existingSession.revokedAt = new Date();
  existingSession.replacedByJti = rotatedPayload.jti;
  await existingSession.save();

  return newTokens;
}

export async function logoutSession(input: {
  refreshToken?: string;
  customerId: string;
  ipAddress?: string;
  correlationId?: string;
}): Promise<void> {
  if (input.refreshToken) {
    await RefreshSession.updateOne(
      { tokenHash: sha256Hex(input.refreshToken), customerId: input.customerId },
      { $set: { revokedAt: new Date() } }
    );
  }

  await AuditLog.create({
    customerId: input.customerId,
    action: 'CUSTOMER_LOGGED_OUT',
    entityType: 'Customer',
    entityId: input.customerId,
    correlationId: input.correlationId,
    ipAddress: input.ipAddress,
  });
}

export async function verifyCustomerEmail(input: {
  email: string;
  token: string;
  ipAddress?: string;
  correlationId?: string;
}): Promise<SanitizedCustomer> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const customer = await Customer.findOne({ email: normalizedEmail }).select(
    '+emailVerificationTokenHash +emailVerificationExpiresAt'
  );

  if (!customer) {
    throw ApiError.badRequest('Invalid verification token or email', undefined, 'INVALID_VERIFICATION');
  }
  if (customer.accountStatus === 'suspended' || customer.accountStatus === 'deleted') {
    throw ApiError.forbidden(
      customer.suspensionReason?.trim() || 'Account is suspended or disabled',
      'ACCOUNT_DISABLED'
    );
  }
  if (customer.emailVerified) {
    return sanitizeCustomer(customer);
  }

  const submittedHash = sha256Hex(input.token.trim());
  const storedHash = customer.emailVerificationTokenHash;
  if (
    !storedHash ||
    storedHash.length !== submittedHash.length ||
    !crypto.timingSafeEqual(Buffer.from(storedHash, 'hex'), Buffer.from(submittedHash, 'hex'))
  ) {
    throw ApiError.badRequest('Invalid email verification token', undefined, 'INVALID_VERIFICATION');
  }

  if (!customer.emailVerificationExpiresAt || customer.emailVerificationExpiresAt < new Date()) {
    throw ApiError.badRequest('Verification token has expired', undefined, 'VERIFICATION_EXPIRED');
  }

  customer.emailVerified = true;
  if (customer.accountStatus === 'pending_verification') {
    customer.accountStatus = 'active';
  }
  customer.emailVerificationTokenHash = undefined;
  customer.emailVerificationExpiresAt = undefined;
  await customer.save();

  await AuditLog.create({
    customerId: customer._id,
    action: 'EMAIL_VERIFIED',
    entityType: 'Customer',
    entityId: String(customer._id),
    correlationId: input.correlationId,
    ipAddress: input.ipAddress,
  });

  return sanitizeCustomer(customer);
}

export async function resendVerificationEmail(input: {
  customerId: string;
  ipAddress?: string;
  correlationId?: string;
}): Promise<{ alreadyVerified: boolean }> {
  const customer = await Customer.findById(input.customerId);
  if (!customer || customer.accountStatus === 'deleted' || customer.accountStatus === 'suspended') {
    throw ApiError.notFound('Customer account not found');
  }
  if (customer.emailVerified) {
    return { alreadyVerified: true };
  }

  const rawToken = generateOpaqueToken(32);
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  customer.emailVerificationTokenHash = sha256Hex(rawToken);
  customer.emailVerificationExpiresAt = expiresAt;
  await customer.save();

  await verificationDispatcher({
    customerId: String(customer._id),
    email: customer.email,
    token: rawToken,
    expiresAt,
  });

  await AuditLog.create({
    customerId: customer._id,
    action: 'EMAIL_VERIFICATION_RESENT',
    entityType: 'Customer',
    entityId: String(customer._id),
    correlationId: input.correlationId,
    ipAddress: input.ipAddress,
  });

  return { alreadyVerified: false };
}

const PASSWORD_RESET_OTP_TTL_MS = 5 * 60 * 1000;
const PASSWORD_RESET_RESEND_COOLDOWN_MS = 60 * 1000;

export async function requestPasswordResetOtp(input: {
  email: string;
  ipAddress?: string;
  correlationId?: string;
}): Promise<{
  email: string;
  expiresAt: string;
  resendAvailableAt: string;
  serverNow: string;
  alreadyActive: boolean;
  deliveryMode: 'smtp' | 'dev_preview';
  devOtp?: string;
}> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const customer = await Customer.findOne({ email: normalizedEmail });
  if (!customer) {
    throw ApiError.notFound('No licensing account found with this email address');
  }
  if (customer.accountStatus === 'suspended' || customer.accountStatus === 'deleted') {
    throw ApiError.forbidden(
      customer.suspensionReason?.trim() || 'Account is suspended or disabled',
      'ACCOUNT_DISABLED'
    );
  }

  return issueAndSendOtp({
    email: normalizedEmail,
    recipientName: customer.name,
    purpose: 'password_reset',
    customerId: customer._id,
    auditAction: 'PASSWORD_RESET_OTP_REQUESTED',
    dispatcher: passwordResetOtpDispatcher,
    ipAddress: input.ipAddress,
    correlationId: input.correlationId,
  });
}

export async function verifyPasswordResetOtp(input: {
  email: string;
  otp: string;
  ipAddress?: string;
  correlationId?: string;
}): Promise<{
  verified: boolean;
  email: string;
  resetToken: string;
  expiresAt: string;
}> {
  const res = await verifyOtpCode({
    ...input,
    purpose: 'password_reset',
    auditAction: 'PASSWORD_RESET_OTP_VERIFIED',
  });
  return {
    verified: res.verified,
    email: res.email,
    resetToken: res.token,
    expiresAt: res.expiresAt,
  };
}

export async function resetPasswordWithOtp(input: {
  email: string;
  otp?: string;
  resetToken?: string;
  newPassword: string;
  ipAddress?: string;
  correlationId?: string;
}): Promise<{ reset: boolean }> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const now = new Date();
  const record = await PasswordResetOtp.findOne({
    email: normalizedEmail,
    purpose: { $ne: 'register' },
    consumedAt: null,
  }).sort({ createdAt: -1 });

  if (!record || record.expiresAt <= now) {
    throw ApiError.badRequest('OTP session expired. Please request a new OTP.', undefined, 'OTP_EXPIRED');
  }

  let matched = false;
  if (input.resetToken && record.resetTokenHash) {
    const subTokenHash = sha256Hex(input.resetToken.trim());
    matched =
      record.resetTokenHash.length === subTokenHash.length &&
      crypto.timingSafeEqual(Buffer.from(record.resetTokenHash, 'hex'), Buffer.from(subTokenHash, 'hex'));
  } else if (input.otp) {
    const subOtpHash = sha256Hex(input.otp.trim());
    matched =
      record.otpHash.length === subOtpHash.length &&
      crypto.timingSafeEqual(Buffer.from(record.otpHash, 'hex'), Buffer.from(subOtpHash, 'hex'));
  }

  if (!matched) {
    throw ApiError.badRequest('Invalid or unverified OTP session', undefined, 'INVALID_OTP');
  }

  const customer = await Customer.findById(record.customerId);
  if (!customer) {
    throw ApiError.notFound('Account not found');
  }
  if (customer.accountStatus === 'suspended' || customer.accountStatus === 'deleted') {
    throw ApiError.forbidden(
      customer.suspensionReason?.trim() || 'Account is suspended or disabled',
      'ACCOUNT_DISABLED'
    );
  }

  customer.passwordHash = await bcrypt.hash(input.newPassword, 12);
  if (!customer.emailVerified && customer.accountStatus === 'pending_verification') {
    customer.emailVerified = true;
    customer.accountStatus = 'active';
  }
  await customer.save();

  record.consumedAt = now;
  await record.save();

  await RefreshSession.updateMany(
    { customerId: customer._id, revokedAt: null },
    { $set: { revokedAt: now } }
  );

  await AuditLog.create({
    customerId: customer._id,
    action: 'PASSWORD_RESET_COMPLETED',
    entityType: 'Customer',
    entityId: String(customer._id),
    correlationId: input.correlationId,
    ipAddress: input.ipAddress,
  });

  return { reset: true };
}

