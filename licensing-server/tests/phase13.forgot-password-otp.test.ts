import './setup-env';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { Customer, PasswordResetOtp, RefreshSession, AuditLog } from '../src/models';
import {
  requestPasswordResetOtp,
  verifyPasswordResetOtp,
  resetPasswordWithOtp,
  setPasswordResetOtpDispatcher,
} from '../src/services/auth.service';
import { sendPasswordResetOtpEmail } from '../src/utils/mailer';

describe('Phase 13 — Forgot Password OTP & Anti-Reset Session Timer', () => {
  it('issues 6-digit OTP, preserves existing cooldown timer without restarting, verifies OTP, and resets password', async () => {
    const customerId = new mongoose.Types.ObjectId();
    let storedHash = await bcrypt.hash('OldPassword@123', 10);
    const otpDocs: any[] = [];
    let revokedSessions = false;
    let capturedOtp = '';

    setPasswordResetOtpDispatcher(async ({ otp }) => {
      capturedOtp = otp;
      return { delivered: false, mode: 'dev_preview' };
    });

    const origCustomerFindOne = Customer.findOne;
    const origCustomerFindById = Customer.findById;
    const origOtpFindOne = PasswordResetOtp.findOne;
    const origOtpUpdateMany = PasswordResetOtp.updateMany;
    const origOtpCreate = PasswordResetOtp.create;
    const origRefreshUpdateMany = RefreshSession.updateMany;
    const origAuditCreate = AuditLog.create;

    const customerDoc: any = {
      _id: customerId,
      name: 'Super Admin',
      email: 'swalimohd048@gmail.com',
      passwordHash: storedHash,
      emailVerified: true,
      accountStatus: 'active',
      role: 'super_admin',
      save: async function saveCustomer() {
        storedHash = this.passwordHash;
        return this;
      },
    };

    (Customer as any).findOne = async () => customerDoc;
    (Customer as any).findById = async () => customerDoc;
    (PasswordResetOtp as any).findOne = (query: any) => ({
      sort: async () => {
        const now = new Date();
        const matching = otpDocs.filter((d) => {
          if (d.email !== query.email) return false;
          if (query.consumedAt === null && d.consumedAt !== null) return false;
          if (query.expiresAt?.$gt && !(d.expiresAt > now)) return false;
          return true;
        });
        return matching[matching.length - 1] ?? null;
      },
    });
    (PasswordResetOtp as any).updateMany = async () => ({ modifiedCount: 0 });
    (PasswordResetOtp as any).create = async (doc: any) => {
      const rec = {
        ...doc,
        consumedAt: null,
        save: async function saveOtp() {
          return this;
        },
      };
      otpDocs.push(rec);
      return rec;
    };
    (RefreshSession as any).updateMany = async () => {
      revokedSessions = true;
      return { modifiedCount: 1 };
    };
    (AuditLog as any).create = async (entry: any) => entry;

    try {
      // 1. Initial request creates OTP + 5m expiry + 60s resend cooldown
      const first = await requestPasswordResetOtp({ email: 'swalimohd048@gmail.com' });
      assert.equal(first.email, 'swalimohd048@gmail.com');
      assert.equal(first.alreadyActive, false);
      assert.ok(/^\d{6}$/.test(capturedOtp));

      // 2. Duplicate request before cooldown MUST NOT restart/reset timer
      const second = await requestPasswordResetOtp({ email: 'swalimohd048@gmail.com' });
      assert.equal(second.alreadyActive, true);
      assert.equal(second.expiresAt, first.expiresAt);
      assert.equal(second.resendAvailableAt, first.resendAvailableAt);

      // 3. Invalid OTP increments attempt count
      await assert.rejects(
        () => verifyPasswordResetOtp({ email: 'swalimohd048@gmail.com', otp: '000000' }),
        /Invalid OTP/
      );
      assert.equal(otpDocs[0].attempts, 1);

      // 4. Valid OTP succeeds and returns resetToken
      const verified = await verifyPasswordResetOtp({
        email: 'swalimohd048@gmail.com',
        otp: capturedOtp,
      });
      assert.equal(verified.verified, true);
      assert.ok(verified.resetToken.length >= 32);

      // 5. Reset password updates hash, consumes OTP, and revokes refresh sessions
      const reset = await resetPasswordWithOtp({
        email: 'swalimohd048@gmail.com',
        resetToken: verified.resetToken,
        newPassword: 'NewAdminPassword@2026',
      });
      assert.equal(reset.reset, true);
      assert.equal(revokedSessions, true);
      assert.notEqual(otpDocs[0].consumedAt, null);
      assert.equal(await bcrypt.compare('NewAdminPassword@2026', storedHash), true);
    } finally {
      setPasswordResetOtpDispatcher(sendPasswordResetOtpEmail);
      (Customer as any).findOne = origCustomerFindOne;
      (Customer as any).findById = origCustomerFindById;
      (PasswordResetOtp as any).findOne = origOtpFindOne;
      (PasswordResetOtp as any).updateMany = origOtpUpdateMany;
      (PasswordResetOtp as any).create = origOtpCreate;
      (RefreshSession as any).updateMany = origRefreshUpdateMany;
      (AuditLog as any).create = origAuditCreate;
    }
  });
});

