import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import prisma from '../src/config/database';
import {
  requestUserPasswordResetOtp,
  verifyUserPasswordResetOtp,
  resetUserPasswordWithOtp,
  setBackendOtpDispatcher,
  requestRegistrationEmailOtp,
  verifyRegistrationEmailOtp,
  verifyRegistrationProof,
  setBackendRegistrationOtpDispatcher,
} from '../src/services/passwordReset.service';
import { sendEmailVerificationOtpEmail, sendPasswordResetOtpEmail } from '../src/utils/mailer';

describe('Backend Password Reset OTP & Session Timer Persistence', () => {
  it('generates OTP, preserves timer across repeat requests, verifies OTP, and updates password', async () => {
    let userHash = await bcrypt.hash('OldPass@1234', 10);
    const otpRows: any[] = [];
    let capturedOtp = '';
    let revokedRefreshTokens = false;

    const origUser = prisma.user;
    const origOtp = (prisma as any).passwordResetOtp;
    const origRefreshToken = prisma.refreshToken;
    const origTx = prisma.$transaction;

    setBackendOtpDispatcher(async ({ otp }) => {
      capturedOtp = otp;
      return { delivered: false, mode: 'dev_preview' };
    });

    (prisma as any).user = {
      findUnique: async () => ({
        id: 'user-admin-1',
        name: 'Admin User',
        email: 'swalimohd048@gmail.com',
        passwordHash: userHash,
        isActive: true,
        isSuspended: false,
      }),
      update: async ({ data }: any) => {
        userHash = data.passwordHash;
        return { id: 'user-admin-1' };
      },
    };

    (prisma as any).passwordResetOtp = {
      findFirst: async ({ where }: any) => {
        const now = new Date();
        const matches = otpRows.filter((r) => {
          if (r.email !== where.email) return false;
          if (where.consumedAt === null && r.consumedAt !== null) return false;
          if (where.expiresAt?.gt && !(r.expiresAt > now)) return false;
          return true;
        });
        return matches[matches.length - 1] ?? null;
      },
      updateMany: async ({ data }: any) => {
        for (const r of otpRows) {
          if (r.consumedAt === null) r.consumedAt = data.consumedAt;
        }
        return { count: otpRows.length };
      },
      create: async ({ data }: any) => {
        const row = {
          id: `otp-${otpRows.length + 1}`,
          consumedAt: null,
          verifiedAt: null,
          resetTokenHash: null,
          ...data,
        };
        otpRows.push(row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const target = otpRows.find((r) => r.id === where.id);
        if (target) Object.assign(target, data);
        return target;
      },
    };

    (prisma as any).refreshToken = {
      updateMany: async () => {
        revokedRefreshTokens = true;
        return { count: 1 };
      },
    };

    (prisma as any).$transaction = async (ops: Promise<any>[]) => Promise.all(ops);

    try {
      const first = await requestUserPasswordResetOtp('swalimohd048@gmail.com');
      assert.equal(first.alreadyActive, false);
      assert.ok(/^\d{6}$/.test(capturedOtp));

      // Calling again during cooldown MUST keep exact same expiry & resend timestamps
      const second = await requestUserPasswordResetOtp('swalimohd048@gmail.com');
      assert.equal(second.alreadyActive, true);
      assert.equal(second.expiresAt, first.expiresAt);
      assert.equal(second.resendAvailableAt, first.resendAvailableAt);

      const verified = await verifyUserPasswordResetOtp('swalimohd048@gmail.com', capturedOtp);
      assert.equal(verified.verified, true);
      assert.ok(verified.resetToken.length >= 32);

      const done = await resetUserPasswordWithOtp({
        email: 'swalimohd048@gmail.com',
        resetToken: verified.resetToken,
        newPassword: 'ResetSuccess@2026',
      });
      assert.equal(done.reset, true);
      assert.equal(revokedRefreshTokens, true);
      assert.equal(await bcrypt.compare('ResetSuccess@2026', userHash), true);
    } finally {
      setBackendOtpDispatcher(sendPasswordResetOtpEmail);
      (prisma as any).user = origUser;
      (prisma as any).passwordResetOtp = origOtp;
      (prisma as any).refreshToken = origRefreshToken;
      (prisma as any).$transaction = origTx;
    }
  });

  it('enforces email OTP verification before account creation', async () => {
    const otpRows: any[] = [];
    let capturedOtp = '';

    const origUser = prisma.user;
    const origOtp = (prisma as any).passwordResetOtp;

    setBackendRegistrationOtpDispatcher(async ({ otp }) => {
      capturedOtp = otp;
      return { delivered: false, mode: 'dev_preview' };
    });

    (prisma as any).user = {
      findUnique: async () => null,
    };

    (prisma as any).passwordResetOtp = {
      findFirst: async ({ where }: any) => {
        const now = new Date();
        const matches = otpRows.filter((r) => {
          if (r.email !== where.email) return false;
          if (where.purpose && r.purpose !== where.purpose) return false;
          if (where.consumedAt === null && r.consumedAt !== null) return false;
          if (where.expiresAt?.gt && !(r.expiresAt > now)) return false;
          return true;
        });
        return matches[matches.length - 1] ?? null;
      },
      updateMany: async () => ({ count: 0 }),
      create: async ({ data }: any) => {
        const row = {
          id: `reg-otp-${otpRows.length + 1}`,
          consumedAt: null,
          verifiedAt: null,
          resetTokenHash: null,
          ...data,
        };
        otpRows.push(row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const target = otpRows.find((r) => r.id === where.id);
        if (target) Object.assign(target, data);
        return target;
      },
    };

    try {
      await assert.rejects(
        () => verifyRegistrationProof({ email: 'fresh@example.com' }),
        /Verify your email/
      );

      const reqRes = await requestRegistrationEmailOtp('fresh@example.com', 'Fresh Biz');
      assert.equal(reqRes.alreadyActive, false);
      assert.ok(/^\d{6}$/.test(capturedOtp));

      const verified = await verifyRegistrationEmailOtp('fresh@example.com', capturedOtp);
      assert.equal(verified.verified, true);
      assert.ok(verified.verificationToken.length >= 32);

      const proof = await verifyRegistrationProof({
        email: 'fresh@example.com',
        verificationToken: verified.verificationToken,
      });
      assert.equal(proof.verifiedVia, 'backend_otp');
      assert.equal(proof.otpRecordId, 'reg-otp-1');

      // Also verify licensingAccessToken acceptance with direct GET /api/customers/me payload shape
      const origFetch = globalThis.fetch;
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            success: true,
            message: 'Customer profile',
            data: {
              id: 'cust-1',
              email: 'gagihay696@epaiy.com',
              emailVerified: true,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )) as typeof fetch;

      try {
        const licProof = await verifyRegistrationProof({
          email: 'gagihay696@epaiy.com',
          licensingAccessToken: 'mock-licensing-jwt',
        });
        assert.equal(licProof.verifiedVia, 'licensing');
      } finally {
        globalThis.fetch = origFetch;
      }
    } finally {
      setBackendRegistrationOtpDispatcher(sendEmailVerificationOtpEmail);
      (prisma as any).user = origUser;
      (prisma as any).passwordResetOtp = origOtp;
    }
  });
});

