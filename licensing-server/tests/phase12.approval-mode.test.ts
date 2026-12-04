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
  Plan,
  Subscription,
  Trial,
} from '../src/models';
import { LicensingSettings } from '../src/models/LicensingSettings';
import { createSubscriptionCheckout } from '../src/services/payment.service';
import { requestPlanApproval } from '../src/services/subscription.service';
import {
  approvePendingSubscriptionAdmin,
  listSubscriptionsAdmin,
  rejectPendingSubscriptionAdmin,
  updateGlobalSettingsAdmin,
} from '../src/services/admin.service';

describe('Phase 12 — Razorpay Feature Toggle & Admin Plan Approval Workflow', () => {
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

  it('serves GET /api/subscriptions/payment-mode reflecting razorpayEnabled toggle', async () => {
    const origFindOne = LicensingSettings.findOne;
    let enabledFlag = false;

    (LicensingSettings as any).findOne = () => ({
      lean: () => ({
        exec: async () => ({ razorpayEnabled: enabledFlag }),
      }),
    });

    try {
      const addr = server.address() as any;

      const resOff = await fetch(`http://127.0.0.1:${addr.port}/api/subscriptions/payment-mode`);
      assert.equal(resOff.status, 200);
      const bodyOff = await resOff.json();
      assert.equal(bodyOff.data.razorpayEnabled, false);
      assert.equal(bodyOff.data.mode, 'admin_approval');

      enabledFlag = true;
      const resOn = await fetch(`http://127.0.0.1:${addr.port}/api/subscriptions/payment-mode`);
      assert.equal(resOn.status, 200);
      const bodyOn = await resOn.json();
      assert.equal(bodyOn.data.razorpayEnabled, true);
      assert.equal(bodyOn.data.mode, 'razorpay');
    } finally {
      (LicensingSettings as any).findOne = origFindOne;
    }
  });

  it('blocks createSubscriptionCheckout with 403 RAZORPAY_DISABLED when Razorpay is inactive', async () => {
    const origFindOne = LicensingSettings.findOne;
    (LicensingSettings as any).findOne = () => ({
      lean: () => ({
        exec: async () => ({ razorpayEnabled: false }),
      }),
    });

    try {
      await assert.rejects(
        () =>
          createSubscriptionCheckout({
            customerId: new mongoose.Types.ObjectId().toString(),
            planCode: 'pro',
            billingInterval: 'month',
          }),
        (err: any) => err?.statusCode === 403 && err?.code === 'RAZORPAY_DISABLED'
      );
    } finally {
      (LicensingSettings as any).findOne = origFindOne;
    }
  });

  it('allows admin to toggle razorpayEnabled in global settings with audit logging', async () => {
    const origUpdate = LicensingSettings.findOneAndUpdate;
    const origAudit = AuditLog.create;
    const logs: any[] = [];

    (LicensingSettings as any).findOneAndUpdate = async (_q: any, update: any) => ({
      key: 'global',
      razorpayEnabled: Boolean(update?.$set?.razorpayEnabled),
    });
    (AuditLog as any).create = async (entry: any) => {
      logs.push(entry);
      return entry;
    };

    try {
      const updated = await updateGlobalSettingsAdmin({
        administratorId: new mongoose.Types.ObjectId().toString(),
        updates: { razorpayEnabled: true },
        reason: 'Enable online Razorpay checkout',
      });
      assert.equal(updated.razorpayEnabled, true);
      assert.equal(logs[0].action, 'ADMIN_SETTINGS_UPDATED');
    } finally {
      (LicensingSettings as any).findOneAndUpdate = origUpdate;
      (AuditLog as any).create = origAudit;
    }
  });

  it('submits pending_approval request without granting entitlement, then approves and issues signed licenses', async () => {
    const customerId = new mongoose.Types.ObjectId();
    const adminId = new mongoose.Types.ObjectId();
    const planId = new mongoose.Types.ObjectId();
    const pendingSubId = new mongoose.Types.ObjectId();
    const deviceObjectId = new mongoose.Types.ObjectId();

    const origStartSession = mongoose.startSession;
    const origSettingsFindOne = LicensingSettings.findOne;
    const origCustomerFindById = Customer.findById;
    const origCustomerUpdateOne = Customer.updateOne;
    const origPlanFindOne = Plan.findOne;
    const origPlanFindById = Plan.findById;
    const origSubFindOne = Subscription.findOne;
    const origSubFindById = Subscription.findById;
    const origSubCreate = Subscription.create;
    const origSubUpdateMany = Subscription.updateMany;
    const origTrialUpdateOne = Trial.updateOne;
    const origDeviceFind = Device.find;
    const origLicenseUpdateMany = License.updateMany;
    const origLicenseCreate = License.create;
    const origAuditCreate = AuditLog.create;

    const auditActions: string[] = [];
    const createdLicenses: any[] = [];

    const proPlanDoc = {
      _id: planId,
      code: 'pro',
      name: 'Pro',
      monthlyPrice: 999,
      annualPrice: 9990,
      currency: 'INR',
      isActive: true,
      version: 1,
      features: {
        maxInvoices: 1000,
        advancedReports: true,
        customTemplates: true,
        multipleUsers: false,
        maxDevices: 2,
      },
    };

    const pendingSubDoc: any = {
      _id: pendingSubId,
      customerId,
      planId,
      status: 'pending_approval',
      billingInterval: 'year',
      requestNotes: 'Bank transfer ref NEFT-8891',
      startsAt: new Date(),
      paidThroughAt: new Date(),
      autoRenew: false,
      paymentProvider: 'manual',
      save: async function saveSub() {
        return this;
      },
    };

    (mongoose as any).startSession = async () => ({
      withTransaction: async (fn: () => Promise<void>) => fn(),
      endSession: async () => {},
    });
    (LicensingSettings as any).findOne = () => ({
      lean: () => ({
        exec: async () => ({
          razorpayEnabled: false,
          maxOfflineLeaseDays: 7,
          onlineRevalidationHours: 24,
        }),
      }),
    });
    (Customer as any).findById = async () => ({
      _id: customerId,
      email: 'buyer@example.com',
      accountStatus: 'active',
    });
    (Customer as any).updateOne = async () => ({ modifiedCount: 1 });
    (Plan as any).findOne = async () => proPlanDoc;
    (Plan as any).findById = () =>
      Object.assign(Promise.resolve(proPlanDoc), {
        session: async () => proPlanDoc,
      });
    (Subscription as any).findOne = async () => null;
    (Subscription as any).create = async (payload: any) => {
      Object.assign(pendingSubDoc, payload);
      return pendingSubDoc;
    };
    (Subscription as any).findById = () =>
      Object.assign(Promise.resolve(pendingSubDoc), {
        session: async () => pendingSubDoc,
      });
    (Subscription as any).updateMany = async () => ({ modifiedCount: 0 });
    (Trial as any).updateOne = async () => ({ modifiedCount: 1 });
    (Device as any).find = () => ({
      session: async () => [
        {
          _id: deviceObjectId,
          deviceId: 'dev-approval-001',
          status: 'active',
        },
      ],
    });
    (License as any).updateMany = async () => ({ modifiedCount: 0 });
    (License as any).create = async (docs: any) => {
      const first = Array.isArray(docs) ? docs[0] : docs;
      createdLicenses.push(first);
      return docs;
    };
    (AuditLog as any).create = async (entry: any) => {
      const items = Array.isArray(entry) ? entry : [entry];
      for (const item of items) {
        auditActions.push(item.action);
      }
      return entry;
    };

    try {
      const submitted = await requestPlanApproval({
        customerId: customerId.toString(),
        planCode: 'pro',
        billingInterval: 'year',
        notes: 'Bank transfer ref NEFT-8891',
      });
      assert.equal(submitted.status, 'pending_approval');
      assert.equal(submitted.billingInterval, 'year');
      assert.equal(createdLicenses.length, 0);

      const approved = await approvePendingSubscriptionAdmin({
        administratorId: adminId.toString(),
        subscriptionId: pendingSubId.toString(),
        reason: 'Verified bank transfer NEFT-8891',
      });
      assert.equal(approved.subscription.status, 'active');
      assert.equal(approved.issuedLicensesCount, 1);
      assert.equal(createdLicenses.length, 1);
      assert.equal(String(createdLicenses[0].deviceId), String(deviceObjectId));
      assert.equal(String(createdLicenses[0].planId), String(planId));
      assert.equal(createdLicenses[0].revocationStatus, 'active');
      assert.ok(pendingSubDoc.paidThroughAt.getTime() > Date.now() + 300 * 86_400_000);

      pendingSubDoc.status = 'pending_approval';
      const rejected = await rejectPendingSubscriptionAdmin({
        administratorId: adminId.toString(),
        subscriptionId: pendingSubId.toString(),
        reason: 'Payment screenshot unclear',
      });
      assert.equal(rejected.status, 'rejected');

      assert.ok(auditActions.includes('SUBSCRIPTION_APPROVAL_REQUESTED'));
      assert.ok(auditActions.includes('ADMIN_SUBSCRIPTION_APPROVED'));
      assert.ok(auditActions.includes('ADMIN_SUBSCRIPTION_REJECTED'));
    } finally {
      (mongoose as any).startSession = origStartSession;
      (LicensingSettings as any).findOne = origSettingsFindOne;
      (Customer as any).findById = origCustomerFindById;
      (Customer as any).updateOne = origCustomerUpdateOne;
      (Plan as any).findOne = origPlanFindOne;
      (Plan as any).findById = origPlanFindById;
      (Subscription as any).findOne = origSubFindOne;
      (Subscription as any).findById = origSubFindById;
      (Subscription as any).create = origSubCreate;
      (Subscription as any).updateMany = origSubUpdateMany;
      (Trial as any).updateOne = origTrialUpdateOne;
      (Device as any).find = origDeviceFind;
      (License as any).updateMany = origLicenseUpdateMany;
      (License as any).create = origLicenseCreate;
      (AuditLog as any).create = origAuditCreate;
    }
  });

  it('places pending_approval requests first in listSubscriptionsAdmin so admin portals immediately surface them', async () => {
    const origSubFind = Subscription.find;
    const origSubCount = Subscription.countDocuments;

    const pendingRow = { _id: 'sub-pending', status: 'pending_approval' };
    const activeRow = { _id: 'sub-active', status: 'active' };

    (Subscription as any).find = (filter: Record<string, unknown> = {}) => {
      const chain: any = {
        populate: () => chain,
        sort: () => chain,
        skip: () => chain,
        limit: () => chain,
        lean: () => chain,
        exec: async () =>
          filter.status === 'pending_approval' ? [pendingRow] : [activeRow],
      };
      return chain;
    };
    (Subscription as any).countDocuments = async () => 2;

    try {
      const res = await listSubscriptionsAdmin(1, 50);
      assert.equal(res.items.length, 2);
      assert.equal((res.items[0] as any).status, 'pending_approval');
      assert.equal((res.items[1] as any).status, 'active');
    } finally {
      (Subscription as any).find = origSubFind;
      (Subscription as any).countDocuments = origSubCount;
    }
  });
});

