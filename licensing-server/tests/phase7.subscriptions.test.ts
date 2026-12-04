import './setup-env';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';

import { app } from '../src/app';
import { AuditLog, Customer, Plan, Subscription } from '../src/models';
import { evaluateSubscriptionEntitlement } from '../src/services/entitlement.service';
import {
  cancelMySubscription,
  markSubscriptionPastDue,
} from '../src/services/subscription.service';
import { signAccessToken } from '../src/utils/tokens';

describe('Phase 7 — Centralized Entitlement Evaluation & Lifecycle Rules', () => {
  const proPlan = {
    features: {
      maxInvoices: 1000,
      advancedReports: true,
      customTemplates: true,
      multipleUsers: false,
      maxDevices: 2,
    },
  };

  it('preserves entitlement for cancelled paid subscriptions until paidThroughAt', () => {
    const now = new Date('2026-12-05T00:00:00Z');
    const paidFuture = new Date('2026-12-20T00:00:00Z');
    const paidPast = new Date('2026-12-01T00:00:00Z');

    const stillPaid = evaluateSubscriptionEntitlement(
      { status: 'cancelled', paidThroughAt: paidFuture },
      proPlan,
      now
    );
    assert.equal(stillPaid.entitled, true);
    assert.equal(stillPaid.accessState, 'cancelled_active');
    assert.equal(stillPaid.features.maxInvoices, 1000);

    const periodEnded = evaluateSubscriptionEntitlement(
      { status: 'cancelled', paidThroughAt: paidPast },
      proPlan,
      now
    );
    assert.equal(periodEnded.entitled, false);
    assert.equal(periodEnded.accessState, 'expired');
    assert.equal(periodEnded.features.maxInvoices, 0);
  });

  it('allows past_due access only within grace period and revokes after graceEndsAt', () => {
    const now = new Date('2026-12-05T12:00:00Z');
    const withinGrace = evaluateSubscriptionEntitlement(
      {
        status: 'past_due',
        paidThroughAt: new Date('2026-12-04T00:00:00Z'),
        graceEndsAt: new Date('2026-12-07T00:00:00Z'),
      },
      proPlan,
      now
    );
    assert.equal(withinGrace.entitled, true);
    assert.equal(withinGrace.accessState, 'grace_period');

    const graceEnded = evaluateSubscriptionEntitlement(
      {
        status: 'past_due',
        paidThroughAt: new Date('2026-12-01T00:00:00Z'),
        graceEndsAt: new Date('2026-12-05T00:00:00Z'),
      },
      proPlan,
      now
    );
    assert.equal(graceEnded.entitled, false);
    assert.equal(graceEnded.accessState, 'expired');
  });

  it('marks subscription cancelled without truncating paidThroughAt', async () => {
    const futureDate = new Date(Date.now() + 15 * 86_400_000);
    const subDoc: any = {
      _id: new mongoose.Types.ObjectId(),
      status: 'active',
      autoRenew: true,
      paidThroughAt: futureDate,
      nextBillingAt: futureDate,
      save: async () => {},
    };

    const origFindOne = Subscription.findOne;
    const origAudit = AuditLog.create;
    (Subscription as any).findOne = () => ({ sort: () => ({ exec: async () => subDoc }) });
    (AuditLog as any).create = async () => ({});

    try {
      const res = await cancelMySubscription({
        customerId: new mongoose.Types.ObjectId().toString(),
        reason: 'Switching plan next month',
      });
      assert.equal(res.status, 'cancelled');
      assert.equal(res.autoRenew, false);
      assert.equal(new Date(res.paidThroughAt).toISOString(), futureDate.toISOString());
      assert.ok(res.accessPreservedUntil);
    } finally {
      (Subscription as any).findOne = origFindOne;
      (AuditLog as any).create = origAudit;
    }
  });

  it('sets past_due grace window on markSubscriptionPastDue', async () => {
    const subDoc: any = {
      _id: new mongoose.Types.ObjectId(),
      customerId: new mongoose.Types.ObjectId(),
      status: 'active',
      paidThroughAt: new Date(),
      save: async () => {},
    };
    const origFindById = Subscription.findById;
    const origAudit = AuditLog.create;
    (Subscription as any).findById = async () => subDoc;
    (AuditLog as any).create = async () => ({});

    try {
      const updated = await markSubscriptionPastDue({
        subscriptionId: String(subDoc._id),
        graceDays: 3,
      });
      assert.equal(updated.status, 'past_due');
      assert.ok(updated.graceEndsAt && updated.graceEndsAt.getTime() > Date.now() + 2 * 86_400_000);
    } finally {
      (Subscription as any).findById = origFindById;
      (AuditLog as any).create = origAudit;
    }
  });
});

describe('Phase 7 — Subscription HTTP Endpoints', () => {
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

  it('returns active subscription & entitlement summary from GET /api/subscriptions/me', async () => {
    const custId = new mongoose.Types.ObjectId().toString();
    const token = signAccessToken({ sub: custId, email: 'pro@test.com', role: 'customer' });

    const origCustomer = Customer.findById;
    const origSubFind = Subscription.find;
    const origPlanFindById = Plan.findById;
    const LicensingSettingsModel = mongoose.models.LicensingSettings;
    const origSettingsFindOne = LicensingSettingsModel.findOne;

    (LicensingSettingsModel as any).findOne = () => ({
      lean: () => ({
        exec: async () => ({ razorpayEnabled: false }),
      }),
    });

    (Customer as any).findById = () => ({
      select: async () => ({
        _id: custId,
        name: 'Pro User',
        email: 'pro@test.com',
        role: 'customer',
        accountStatus: 'active',
        emailVerified: true,
      }),
    });

    const planId = new mongoose.Types.ObjectId();
    const paidThroughAt = new Date(Date.now() + 20 * 86_400_000);
    (Subscription as any).find = () => ({
      sort: () => ({
        limit: () => ({
          exec: async () => [
            {
              _id: new mongoose.Types.ObjectId(),
              customerId: custId,
              planId,
              status: 'active',
              startsAt: new Date(),
              paidThroughAt,
              autoRenew: true,
              paymentProvider: 'razorpay',
              billingInterval: 'month',
              createdAt: new Date(),
            },
          ],
        }),
      }),
    });

    (Plan as any).findById = () => ({
      exec: async () => ({
        _id: planId,
        code: 'pro',
        name: 'Pro',
        monthlyPrice: 999,
        annualPrice: 9990,
        currency: 'INR',
        version: 1,
        features: {
          maxInvoices: 1000,
          advancedReports: true,
          customTemplates: true,
          multipleUsers: false,
          maxDevices: 2,
        },
      }),
    });

    try {
      const addr = server.address() as any;
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/subscriptions/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.equal(body.data.subscription.status, 'active');
      assert.equal(body.data.plan.code, 'pro');
      assert.equal(body.data.entitlement.entitled, true);
      assert.equal(body.data.entitlement.features.maxInvoices, 1000);
    } finally {
      (LicensingSettingsModel as any).findOne = origSettingsFindOne;
      (Customer as any).findById = origCustomer;
      (Subscription as any).find = origSubFind;
      (Plan as any).findById = origPlanFindById;
    }
  });
});

