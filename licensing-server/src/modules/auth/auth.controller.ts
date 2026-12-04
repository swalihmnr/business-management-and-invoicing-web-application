import type { Request, Response } from 'express';
import { ApiResponse } from '../../utils/ApiResponse';
import {
  loginCustomer,
  logoutSession,
  refreshSession,
  registerCustomer,
  requestPasswordResetOtp,
  requestRegistrationOtp,
  resendVerificationEmail,
  resetPasswordWithOtp,
  verifyCustomerEmail,
  verifyPasswordResetOtp,
  verifyRegistrationOtp,
} from '../../services/auth.service';

export async function requestRegistrationOtpController(req: Request, res: Response): Promise<void> {
  const result = await requestRegistrationOtp({
    name: req.body.name,
    email: req.body.email,
    ipAddress: req.ip,
    correlationId: req.correlationId,
  });

  res.json(
    ApiResponse.success(
      result.alreadyActive
        ? 'An active verification OTP already exists for this session timer'
        : 'Email verification OTP sent',
      result
    )
  );
}

export async function verifyRegistrationOtpController(req: Request, res: Response): Promise<void> {
  const result = await verifyRegistrationOtp({
    email: req.body.email,
    otp: req.body.otp,
    ipAddress: req.ip,
    correlationId: req.correlationId,
  });

  res.json(ApiResponse.success('Email verified successfully', result));
}

export async function registerController(req: Request, res: Response): Promise<void> {
  const result = await registerCustomer({
    name: req.body.name,
    email: req.body.email,
    password: req.body.password,
    otp: req.body.otp,
    verificationToken: req.body.verificationToken,
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
    correlationId: req.correlationId,
  });

  res.status(201).json(
    ApiResponse.success('Account registered successfully', {
      customer: result.customer,
      accessToken: result.tokens.accessToken,
      refreshToken: result.tokens.refreshToken,
    })
  );
}

export async function loginController(req: Request, res: Response): Promise<void> {
  const result = await loginCustomer({
    email: req.body.email,
    password: req.body.password,
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
    correlationId: req.correlationId,
  });

  res.json(
    ApiResponse.success('Signed in successfully', {
      customer: result.customer,
      accessToken: result.tokens.accessToken,
      refreshToken: result.tokens.refreshToken,
    })
  );
}

export async function refreshController(req: Request, res: Response): Promise<void> {
  const tokens = await refreshSession({
    refreshToken: req.body.refreshToken,
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  res.json(ApiResponse.success('Tokens refreshed', tokens));
}

export async function logoutController(req: Request, res: Response): Promise<void> {
  await logoutSession({
    refreshToken: req.body.refreshToken,
    customerId: req.customer!.id,
    ipAddress: req.ip,
    correlationId: req.correlationId,
  });

  res.json(ApiResponse.success('Logged out successfully', null));
}

export async function verifyEmailController(req: Request, res: Response): Promise<void> {
  const customer = await verifyCustomerEmail({
    email: req.body.email,
    token: req.body.token,
    ipAddress: req.ip,
    correlationId: req.correlationId,
  });

  res.json(ApiResponse.success('Email verified successfully', { customer }));
}

export async function resendVerificationController(req: Request, res: Response): Promise<void> {
  const result = await resendVerificationEmail({
    customerId: req.customer!.id,
    ipAddress: req.ip,
    correlationId: req.correlationId,
  });

  res.json(
    ApiResponse.success(
      result.alreadyVerified ? 'Email is already verified' : 'Verification email sent',
      result
    )
  );
}

export async function forgotPasswordController(req: Request, res: Response): Promise<void> {
  const result = await requestPasswordResetOtp({
    email: req.body.email,
    ipAddress: req.ip,
    correlationId: req.correlationId,
  });

  res.json(
    ApiResponse.success(
      result.alreadyActive
        ? 'An active OTP already exists for this session timer'
        : 'Password reset OTP issued',
      result
    )
  );
}

export async function verifyResetOtpController(req: Request, res: Response): Promise<void> {
  const result = await verifyPasswordResetOtp({
    email: req.body.email,
    otp: req.body.otp,
    ipAddress: req.ip,
    correlationId: req.correlationId,
  });

  res.json(ApiResponse.success('OTP verified successfully', result));
}

export async function resetPasswordController(req: Request, res: Response): Promise<void> {
  const result = await resetPasswordWithOtp({
    email: req.body.email,
    otp: req.body.otp,
    resetToken: req.body.resetToken,
    newPassword: req.body.newPassword,
    ipAddress: req.ip,
    correlationId: req.correlationId,
  });

  res.json(ApiResponse.success('Password reset successfully. Please sign in with your new password.', result));
}

