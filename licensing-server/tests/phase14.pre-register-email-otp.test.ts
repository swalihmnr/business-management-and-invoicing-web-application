import './setup-env';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Customer, PasswordResetOtp, RefreshSession, AuditLog } from '../src/models';
import {
  requestRegistrationOtp,
  verifyRegistrationOtp,
  registerCustomer,
  setRegistrationOtpDispatcher,
} from '../src/services/auth.service';

describe('Phase 14 — Pre-Registration Email Verification OTP', () => {
  it('requires valid email OTP verification BEFORE creating customer and creates customer already verified', async () => {
    const otpDocs: any[] = [];
    const createdCustomers: any[] = [];
    let capturedOtp = '';

    setRegistrationOtpDispatcher(async ({ otp }) => {
      capturedOtp = otp;
      return { delivered: false, mode: 'dev_preview' };
    });

    const origCustomerFindOne = Customer.findOne;
    const origCustomerCreate = Customer.create;
    const origOtpFindOne = PasswordResetOtp.findOne;
    const origOtpUpdateMany = PasswordResetOtp.updateMany;
    const origOtpCreate = PasswordResetOtp.create;
    const origRefreshCreate = RefreshSession.create;
    const origAuditCreate = AuditLog.create;

    (Customer as any).findOne = async ({ email }: any) =>
      createdCustomers.find((c) => c.email === email) ?? null;
    (Customer as any).create = async (doc: any) => {
      const created = {
        _id: new mongoose.Types.ObjectId(),
        createdAt: new Date(),
        ...doc,
      };
      createdCustomers.push(created);
      return created;
    };
    (PasswordResetOtp as any).findOne = (query: any) => ({
      sort: async () => {
        const now = new Date();
        const matching = otpDocs.filter((d) => {
          if (d.email !== query.email) return false;
          if (query.purpose && d.purpose !== query.purpose) return false;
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
    (RefreshSession as any).create = async (doc: any) => doc;
    (AuditLog as any).create = async (doc: any) => doc;

    try {
      // 1. Registering without verifying OTP first MUST fail and create 0 customers
      await assert.rejects(
        () =>
          registerCustomer({
            name: 'New Owner',
            email: 'newowner@example.com',
            password: 'Password@123',
          }),
        /Verify your email/
      );
      assert.equal(createdCustomers.length, 0);

      // 2. Request registration OTP — still creates 0 customers
      const otpReq = await requestRegistrationOtp({
        name: 'New Owner',
        email: 'newowner@example.com',
      });
      assert.equal(otpReq.alreadyActive, false);
      assert.ok(/^\d{6}$/.test(capturedOtp));
      assert.equal(createdCustomers.length, 0);

      // 3. Invalid OTP is rejected and creates 0 customers
      await assert.rejects(
        () => verifyRegistrationOtp({ email: 'newowner@example.com', otp: '000000' }),
        /Invalid OTP/
      );
      assert.equal(createdCustomers.length, 0);

      // 4. Valid OTP verifies email & returns verificationToken (still 0 customers until registerCustomer)
      const verified = await verifyRegistrationOtp({
        email: 'newowner@example.com',
        otp: capturedOtp,
      });
      assert.equal(verified.verified, true);
      assert.ok(verified.verificationToken);
      assert.equal(createdCustomers.length, 0);

      // 5. Registering with verificationToken creates Customer ALREADY verified & active
      const reg = await registerCustomer({
        name: 'New Owner',
        email: 'newowner@example.com',
        password: 'Password@123',
        verificationToken: verified.verificationToken,
      });
      assert.equal(createdCustomers.length, 1);
      assert.equal(reg.customer.emailVerified, true);
      assert.equal(reg.customer.accountStatus, 'active');
      assert.ok(reg.tokens.accessToken);
      assert.ok(otpDocs[0].consumedAt instanceof Date);
    } finally {
      Customer.findOne = origCustomerFindOne;
      Customer.create = origCustomerCreate;
      PasswordResetOtp.findOne = origOtpFindOne;
      PasswordResetOtp.updateMany = origOtpUpdateMany;
      PasswordResetOtp.create = origOtpCreate;
      RefreshSession.create = origRefreshCreate;
      AuditLog.create = origAuditCreate;
    }
  });
});

