import './setup-env';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';

import { app } from '../src/app';
import {
  AuditLog,
  Customer,
  Device,
  License,
  Payment,
  Plan,
  RefreshSession,
  Subscription,
  Trial,
} from '../src/models';
import {
  deleteCustomerAdmin,
  extendTrialAdmin,
  getAdminOverview,
  setDeviceStatusAdmin,
  updateCustomerAccountStatusAdmin,
  updatePlanAdmin,
} from '../src/services/admin.service';
import { validateLicenseOnline } from '../src/services/licenseValidation.service';
import { PasswordResetOtp } from '../src/models/PasswordResetOtp';
import { signAccessToken } from '../src/utils/tokens';

describe('Phase 9 — Admin RBAC, Lifecycle Controls & Audit Logging', () => {
  let server: http.Server;

  beforeEach(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  });

  it('blocks ordinary customers from accessing /api/admin/* endpoints (403 FORBIDDEN)', async () => {
    const custId = new mongoose.Types.ObjectId().toString();
    const customerToken = signAccessToken({ sub: custId, email: 'cust@test.com', role: 'customer' });

    const origFindById = Customer.findById;
    (Customer as any).findById = () => ({
      select: async () => ({
        _id: custId,
        name: 'Regular Customer',
        email: 'cust@test.com',
        role: 'customer',
        accountStatus: 'active',
        emailVerified: true,
      }),
    });

    try {
      const addr = server.address() as any;
      for (const ep of [
        '/api/admin/overview',
        '/api/admin/customers',
        '/api/admin/subscriptions',
        '/api/admin/trials',
        '/api/admin/licenses',
        '/api/admin/devices',
        '/api/admin/payments',
      ]) {
        const res = await fetch(`http://127.0.0.1:${addr.port}${ep}`, {
          headers: { Authorization: `Bearer ${customerToken}` },
        });
        assert.equal(res.status, 403, `Expected 403 for ${ep}`);
      }
    } finally {
      (Customer as any).findById = origFindById;
    }
  });

  it('computes overview KPIs and normalized MRR for monthly & annual active subscriptions', async () => {
    const adminId = new mongoose.Types.ObjectId().toString();
    const adminToken = signAccessToken({ sub: adminId, email: 'admin@biz.com', role: 'super_admin' });

    const origCustomerFindById = Customer.findById;
    const origCustCount = Customer.countDocuments;
    const origSubCount = Subscription.countDocuments;
    const origTrialCount = Trial.countDocuments;
    const origPayCount = Payment.countDocuments;
    const origDevCount = Device.countDocuments;
    const origDevAgg = Device.aggregate;
    const origSubFind = Subscription.find;

    (Customer as any).findById = () => ({
      select: async () => ({
        _id: adminId,
        name: 'Vendor SuperAdmin',
        email: 'admin@biz.com',
        role: 'super_admin',
        accountStatus: 'active',
        emailVerified: true,
      }),
    });
    (Customer as any).countDocuments = async () => 42;
    (Subscription as any).countDocuments = async () => 18;
    (Trial as any).countDocuments = async (q: any) => (q.$or ? 9 : 11);
    (Payment as any).countDocuments = async () => 2;
    (Device as any).countDocuments = async () => 27;
    (Device as any).aggregate = async () => [
      { _id: { platform: 'win32', architecture: 'x64' }, count: 12 },
      { _id: { platform: 'darwin', architecture: 'arm64' }, count: 10 },
      { _id: { platform: 'linux', architecture: 'x64' }, count: 5 },
    ];
    (Subscription as any).find = () => ({
      populate: () => ({
        lean: () => ({
          exec: async () => [
            { billingInterval: 'month', planId: { monthlyPrice: 999, annualPrice: 9990 } },
            { billingInterval: 'year', planId: { monthlyPrice: 999, annualPrice: 12000 } },
          ],
        }),
      }),
    });

    try {
      const addr = server.address() as any;
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/admin/overview`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.equal(body.data.totalCustomers, 42);
      assert.equal(body.data.activeSubscriptions, 18);
      assert.equal(body.data.monthlyRecurringRevenue, 1999); // 999 + (12000 / 12)
      assert.equal(body.data.platformBreakdown.length, 3);
    } finally {
      (Customer as any).findById = origCustomerFindById;
      (Customer as any).countDocuments = origCustCount;
      (Subscription as any).countDocuments = origSubCount;
      (Trial as any).countDocuments = origTrialCount;
      (Payment as any).countDocuments = origPayCount;
      (Device as any).countDocuments = origDevCount;
      (Device as any).aggregate = origDevAgg;
      (Subscription as any).find = origSubFind;
    }
  });

  it('audits customer suspension, plan updates, trial extensions, and device revocation', async () => {
    const adminId = new mongoose.Types.ObjectId().toString();
    const custId = new mongoose.Types.ObjectId();
    const recordedLogs: any[] = [];

    const origCustFindById = Customer.findById;
    const origSessUpdateMany = RefreshSession.updateMany;
    const origAuditCreate = AuditLog.create;
    const origPlanFindById = Plan.findById;
    const origTrialFindById = Trial.findById;
    const origSubUpdateMany = Subscription.updateMany;
    const origDevFindById = Device.findById;
    const origLicUpdateMany = License.updateMany;

    (AuditLog as any).create = async (doc: any) => {
      recordedLogs.push(doc);
      return doc;
    };

    try {
      // 1. Suspend customer -> revokes active refresh sessions and saves suspension reason
      let revokedSessions = false;
      const suspendedCustomer: any = {
        _id: custId,
        email: 'cust@example.com',
        name: 'Customer',
        role: 'customer',
        accountStatus: 'active',
        save: async () => {},
      };
      (Customer as any).findById = async () => suspendedCustomer;
      (RefreshSession as any).updateMany = async () => {
        revokedSessions = true;
        return { modifiedCount: 2 };
      };
      await updateCustomerAccountStatusAdmin({
        administratorId: adminId,
        customerId: custId.toString(),
        accountStatus: 'suspended',
        reason: 'Abuse review',
      });
      assert.equal(revokedSessions, true);
      assert.equal(suspendedCustomer.suspensionReason, 'Abuse review');
      assert.ok(suspendedCustomer.suspendedAt instanceof Date);

      const validationRes = await validateLicenseOnline({
        customerId: custId.toString(),
        deviceId: 'dev-1',
        challengeId: 'ch-1',
        signatureBase64: 'sig',
      });
      assert.equal(validationRes.valid, false);
      assert.equal(validationRes.licenseStatus, 'revoked');
      assert.equal(validationRes.reason, 'Abuse review');

      // 2. Plan feature update increments version
      const planDoc: any = {
        _id: new mongoose.Types.ObjectId(),
        version: 1,
        features: { maxInvoices: 100, advancedReports: false, customTemplates: false, multipleUsers: false, maxDevices: 1 },
        save: async () => {},
      };
      (Plan as any).findById = async () => planDoc;
      await updatePlanAdmin({
        administratorId: adminId,
        planId: String(planDoc._id),
        updates: {
          features: { maxInvoices: 200, advancedReports: true, customTemplates: false, multipleUsers: false, maxDevices: 2 },
        },
        reason: 'Bumped Basic limit',
      });
      assert.equal(planDoc.version, 2);

      // 3. Extend trial updates Trial & trialing Subscription
      const trialDoc: any = {
        _id: new mongoose.Types.ObjectId(),
        customerId: custId,
        status: 'expired',
        expiresAt: new Date(Date.now() - 1000),
        durationDays: 7,
        save: async () => {},
      };
      (Trial as any).findById = async () => trialDoc;
      (Subscription as any).updateMany = async () => ({ modifiedCount: 1 });
      await extendTrialAdmin({
        administratorId: adminId,
        trialId: String(trialDoc._id),
        extraDays: 5,
        reason: 'Support goodwill extension',
      });
      assert.equal(trialDoc.status, 'active');
      assert.equal(trialDoc.durationDays, 12);

      // 4. Revoke device revokes active bound licenses
      (Device as any).findById = async () => ({
        _id: new mongoose.Types.ObjectId(),
        customerId: custId,
        deviceId: 'dev-compromised',
        status: 'active',
        save: async () => {},
      });
      (License as any).updateMany = async () => ({ modifiedCount: 3 });
      const devRes = await setDeviceStatusAdmin({
        administratorId: adminId,
        deviceObjectId: new mongoose.Types.ObjectId().toString(),
        status: 'revoked',
        reason: 'Laptop stolen',
      });
      assert.equal(devRes.revokedLicenses, 3);

      assert.equal(recordedLogs.length, 4);
      assert.deepEqual(
        recordedLogs.map((l) => l.action),
        [
          'ADMIN_CUSTOMER_SUSPENDED',
          'ADMIN_PLAN_UPDATED',
          'ADMIN_TRIAL_EXTENDED',
          'ADMIN_DEVICE_REVOKED',
        ]
      );

      // 5. Delete customer permanently purges customer & linked docs so email can re-register
      const deletedTargets: string[] = [];
      (RefreshSession as any).deleteMany = async () => { deletedTargets.push('sessions'); return {}; };
      (PasswordResetOtp as any).deleteMany = async () => { deletedTargets.push('otps'); return {}; };
      (License as any).deleteMany = async () => { deletedTargets.push('licenses'); return {}; };
      (Device as any).deleteMany = async () => { deletedTargets.push('devices'); return {}; };
      (Trial as any).deleteMany = async () => { deletedTargets.push('trials'); return {}; };
      (Subscription as any).deleteMany = async () => { deletedTargets.push('subs'); return {}; };
      (Payment as any).deleteMany = async () => { deletedTargets.push('payments'); return {}; };
      (Customer as any).deleteOne = async () => { deletedTargets.push('customer'); return { deletedCount: 1 }; };
      const delRes = await deleteCustomerAdmin({
        administratorId: adminId,
        customerId: custId.toString(),
        reason: 'User requested purge',
      });
      assert.equal(delRes.deletedEmail, 'cust@example.com');
      assert.ok(deletedTargets.includes('customer'));
      assert.ok(deletedTargets.includes('otps'));
      assert.equal(recordedLogs[4].action, 'ADMIN_CUSTOMER_DELETED');
    } finally {
      (Customer as any).findById = origCustFindById;
      (RefreshSession as any).updateMany = origSessUpdateMany;
      (AuditLog as any).create = origAuditCreate;
      (Plan as any).findById = origPlanFindById;
      (Trial as any).findById = origTrialFindById;
      (Subscription as any).updateMany = origSubUpdateMany;
      (Device as any).findById = origDevFindById;
      (License as any).updateMany = origLicUpdateMany;
    }
  });
});

