import { z } from 'zod';

export const requestRegistrationOtpSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Name must be at least 2 characters')
    .max(120, 'Name cannot exceed 120 characters')
    .refine((v) => /[a-zA-Z]/.test(v), 'Name must contain letters')
    .optional(),
  email: z.string().trim().toLowerCase().email('Valid email address is required').max(254),
});

export const verifyRegistrationOtpSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid email address is required').max(254),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
});

export const registerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Name must be at least 2 characters')
    .max(120, 'Name cannot exceed 120 characters')
    .refine((v) => /[a-zA-Z]/.test(v), 'Name must contain letters'),
  email: z.string().trim().toLowerCase().email('Valid email address is required').max(254),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password cannot exceed 128 characters'),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'OTP must be a 6-digit code')
    .optional(),
  verificationToken: z.string().trim().min(16).max(256).optional(),
}).refine((v) => Boolean(v.otp || v.verificationToken), {
  message: 'Verify your email with a 6-digit OTP before creating your account',
  path: ['otp'],
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid email address is required').max(254),
  password: z.string().min(1, 'Password is required').max(128),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token is required'),
});

export const logoutSchema = z.object({
  refreshToken: z.string().optional(),
});

export const verifyEmailSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid email address is required').max(254),
  token: z.string().trim().min(16, 'Verification token is invalid').max(256),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid email address is required').max(254),
});

export const verifyResetOtpSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid email address is required').max(254),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
});

export const resetPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid email address is required').max(254),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'OTP must be a 6-digit code')
    .optional(),
  resetToken: z.string().trim().min(16).max(256).optional(),
  newPassword: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password cannot exceed 128 characters'),
}).refine((v) => Boolean(v.otp || v.resetToken), {
  message: 'OTP or verification token is required',
  path: ['otp'],
});

