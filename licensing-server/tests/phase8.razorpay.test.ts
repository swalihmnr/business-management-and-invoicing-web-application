import './setup-env';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import mongoose from 'mongoose';

import { app } from '../src/app';
import {
  AuditLog,
  Customer,
  Device,
  License,
  LicensingSettings,
  Payment,
  Plan,
  Subscription,
  Trial,
  WebhookEvent,
} from '../src/models';
import { resetSigningKeysCache, setSigningKeysForTesting } from '../src/config/keys';
import {
  createSubscriptionCheckout,
  processRazorpayWebhook,
  resetRazorpayClient,
  setRazorpayClientForTesting,
  verifyRazorpayWebhookSignature,
} from '../src/services/payment.service';

const TEST_WEBHOOK_SECRET = 'rzp_whsec_test_secret_1234567890';

function signWebhookBody(rawBody: Buffer, secret: string = TEST_WEBHOOK_SECRET): string {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}

describe('Phase 8 — Razorpay Checkout, Raw-Body Webhook HMAC & Idempotency', () => {
  beforeEach(() => {
    process.env['RAZORPAY_WEBHOOK_SECRET'] = TEST_WEBHOOK_SECRET;
    process.env['RAZORPAY_KEY_ID'] = 'rzp_test_key_001';
    process.env['RAZORPAY_KEY_SECRET'] = 'rzp_test_secret_001';
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    setSigningKeysForTesting({
      activeKeyId: 'ed25519-v1',
      privateKey,
      publicKeysPem: { 'ed25519-v1': publicKey.export({ format: 'pem', type: 'spki' }) as string },
    });
  });

  afterEach(() => {
    resetRazorpayClient();
    resetSigningKeysCache();
    delete process.env['RAZORPAY_WEBHOOK_SECRET'];
    delete process.env['RAZORPAY_KEY_ID'];
    delete process.env['RAZORPAY_KEY_SECRET'];
  });

  it('verifies raw-body Razorpay HMAC signature and rejects tampered or invalid signatures', () => {
    const raw = Buffer.from('{"event":"subscription.charged","payload":{}}', 'utf8');
    const validSig = signWebhookBody(raw);

    assert.equal(verifyRazorpayWebhookSignature(raw, validSig, TEST_WEBHOOK_SECRET), true);
    assert.equal(verifyRazorpayWebhookSignature(raw, '0'.repeat(64), TEST_WEBHOOK_SECRET), false);
    assert.equal(
      verifyRazorpayWebhookSignature(Buffer.from('{"event":"tampered"}'), validSig, TEST_WEBHOOK_SECRET),
      false
    );
    assert.equal(verifyRazorpayWebhookSignature(raw, undefined, TEST_WEBHOOK_SECRET), false);
  });

  it('creates checkout using server-authoritative plan pricing (never client price)', async () => {
    const customerId = new mongoose.Types.ObjectId().toString();
    const origCustomer = Customer.findById;
    const origPlan = Plan.findOne;
    const origAudit = AuditLog.create;
    const LicensingSettingsModel = mongoose.models.LicensingSettings;
    const origSettingsFindOne = LicensingSettingsModel.findOne;

    (LicensingSettingsModel as any).findOne = () => ({
      lean: () => ({
        exec: async () => ({ razorpayEnabled: true }),
      }),
    });
    (Customer as any).findById = async () => ({
      _id: customerId,
      emailVerified: true,
      accountStatus: 'active',
    });
    (Plan as any).findOne = async () => ({
      _id: new mongoose.Types.ObjectId(),
      code: 'pro',
      name: 'Pro',
      description: 'Pro Plan',
      monthlyPrice: 999,
      annualPrice: 9990,
      currency: 'INR',
      isActive: true,
    });
    (AuditLog as any).create = async () => ({});

    let capturedAmountPaise = 0;
    setRazorpayClientForTesting({
      createPlan: async (p) => {
        capturedAmountPaise = p.amountPaise;
        return { id: 'plan_rzp_pro_yr' };
      },
      createSubscription: async () => ({
        id: 'sub_rzp_001',
        short_url: 'https://rzp.io/i/test123',
        status: 'created',
      }),
      cancelSubscription: async () => {},
    });

    try {
      const checkout = await createSubscriptionCheckout({
        customerId,
        planCode: 'pro',
        billingInterval: 'year',
        deviceId: 'dev-1',
      });
      assert.equal(capturedAmountPaise, 999000);
      assert.equal(checkout.plan.amount, 9990);
      assert.equal(checkout.checkoutUrl, 'https://rzp.io/i/test123');
      assert.equal(checkout.providerSubscriptionId, 'sub_rzp_001');
    } finally {
      (LicensingSettingsModel as any).findOne = origSettingsFindOne;
      (Customer as any).findById = origCustomer;
      (Plan as any).findOne = origPlan;
      (AuditLog as any).create = origAudit;
    }
  });

  it('activates subscription transactionally on verified webhook and ignores duplicate event deliveries', async () => {
    const customerId = new mongoose.Types.ObjectId();
    const planId = new mongoose.Types.ObjectId();

    const origWebhookFind = WebhookEvent.findOne;
    const origWebhookCreate = WebhookEvent.create;
    const origStartSession = mongoose.startSession;
    const origSubFindOne = Subscription.findOne;
    const origSubUpdateMany = Subscription.updateMany;
    const origSubCreate = Subscription.create;
    const origTrialUpdate = Trial.updateOne;
    const origPlanFindOne = Plan.findOne;
    const origPaymentUpdateOne = Payment.updateOne;
    const origDeviceFind = Device.find;
    const origLicUpdateMany = License.updateMany;
    const origLicCreate = License.create;
    const origSettingsFindOne = LicensingSettings.findOne;
    const origAuditCreate = AuditLog.create;

    let savedWebhookStatus = 'received';
    let subCreatedCount = 0;
    let issuedLicensesCount = 0;
    const processedEvents = new Set<string>();

    (WebhookEvent as any).findOne = async ({ providerEventId }: { providerEventId: string }) => {
      if (processedEvents.has(providerEventId)) {
        return { providerEventId, processingStatus: 'processed' };
      }
      return null;
    };
    (WebhookEvent as any).create = async (doc: any) => ({
      ...doc,
      save: async function () {
        savedWebhookStatus = this.processingStatus;
        if (this.processingStatus === 'processed') {
          processedEvents.add(doc.providerEventId);
        }
      },
    });
    (mongoose as any).startSession = async () => ({
      withTransaction: async (fn: () => Promise<void>) => fn(),
      endSession: async () => {},
    });

    (Subscription as any).findOne = () => ({ session: async () => null });
    (Subscription as any).updateMany = async () => ({ modifiedCount: 1 });
    (Subscription as any).create = async (docs: any[]) => {
      subCreatedCount += 1;
      return [{ ...docs[0], _id: new mongoose.Types.ObjectId() }];
    };
    (Trial as any).updateOne = async () => ({ modifiedCount: 1 });
    (Plan as any).findOne = () => ({
      session: async () => ({
        _id: planId,
        code: 'pro',
        name: 'Pro',
        monthlyPrice: 999,
        annualPrice: 9990,
        currency: 'INR',
        version: 1,
        features: { maxInvoices: 1000, advancedReports: true, customTemplates: true, multipleUsers: false, maxDevices: 2 },
      }),
    });
    (Payment as any).updateOne = async () => ({ acknowledged: true });
    (Device as any).find = () => ({
      session: async () => [{ _id: new mongoose.Types.ObjectId(), deviceId: 'dev-rzp-001', status: 'active' }],
    });
    (LicensingSettings as any).findOne = () => ({
      lean: () => ({
        exec: async () => ({
          defaultTrialDays: 7,
          defaultMaxDevices: 2,
          maxTrialsPerInstallation: 1,
          maxOfflineLeaseDays: 7,
          onlineRevalidationHours: 24,
        }),
      }),
    });
    (License as any).updateMany = async () => ({ modifiedCount: 0 });
    (License as any).create = async (docs: any[]) => {
      issuedLicensesCount += 1;
      return docs;
    };
    (AuditLog as any).create = async () => ({});

    const payload = {
      event: 'subscription.activated',
      created_at: 1796000000,
      payload: {
        subscription: {
          entity: {
            id: 'sub_live_1',
            plan_id: 'plan_rzp_pro',
            current_end: Math.floor((Date.now() + 30 * 86_400_000) / 1000),
            notes: {
              customerId: customerId.toString(),
              planCode: 'pro',
              billingInterval: 'month',
            },
          },
        },
        payment: {
          entity: {
            id: 'pay_live_1',
            subscription_id: 'sub_live_1',
            amount: 99900,
            currency: 'INR',
            created_at: 1796000000,
          },
        },
      },
    };
    const rawBody = Buffer.from(JSON.stringify(payload), 'utf8');
    const sig = signWebhookBody(rawBody);

    try {
      const first = await processRazorpayWebhook({
        rawBody,
        signatureHeader: sig,
        eventIdHeader: 'evt_rzp_001',
        payload,
      });
      assert.equal(first.duplicate, false);
      assert.equal(savedWebhookStatus, 'processed');
      assert.equal(subCreatedCount, 1);
      assert.equal(issuedLicensesCount, 1);

      // Duplicate webhook retry with same eventId must be strictly idempotent
      const retry = await processRazorpayWebhook({
        rawBody,
        signatureHeader: sig,
        eventIdHeader: 'evt_rzp_001',
        payload,
      });
      assert.equal(retry.duplicate, true);
      assert.equal(subCreatedCount, 1);
      assert.equal(issuedLicensesCount, 1);
    } finally {
      (WebhookEvent as any).findOne = origWebhookFind;
      (WebhookEvent as any).create = origWebhookCreate;
      (mongoose as any).startSession = origStartSession;
      (Subscription as any).findOne = origSubFindOne;
      (Subscription as any).updateMany = origSubUpdateMany;
      (Subscription as any).create = origSubCreate;
      (Trial as any).updateOne = origTrialUpdate;
      (Plan as any).findOne = origPlanFindOne;
      (Payment as any).updateOne = origPaymentUpdateOne;
      (Device as any).find = origDeviceFind;
      (License as any).updateMany = origLicUpdateMany;
      (License as any).create = origLicCreate;
      (LicensingSettings as any).findOne = origSettingsFindOne;
      (AuditLog as any).create = origAuditCreate;
    }
  });

  it('revokes licenses & suspends subscription on refund / chargeback webhook', async () => {
    const subId = new mongoose.Types.ObjectId();
    const payId = new mongoose.Types.ObjectId();
    const custId = new mongoose.Types.ObjectId();

    const origWebhookFind = WebhookEvent.findOne;
    const origWebhookCreate = WebhookEvent.create;
    const origPaymentFindOne = Payment.findOne;
    const origSubUpdateOne = Subscription.updateOne;
    const origLicUpdateMany = License.updateMany;
    const origAuditCreate = AuditLog.create;
    const origStartSession = mongoose.startSession;

    let revokedStatus = '';
    let subSuspended = false;

    (WebhookEvent as any).findOne = async () => null;
    (WebhookEvent as any).create = async (doc: any) => ({ ...doc, save: async () => {} });
    (mongoose as any).startSession = async () => ({
      withTransaction: async (fn: () => Promise<void>) => fn(),
      endSession: async () => {},
    });
    (Payment as any).findOne = async () => ({
      _id: payId,
      customerId: custId,
      subscriptionId: subId,
      status: 'captured',
      save: async () => {},
    });
    (Subscription as any).updateOne = async (_q: any, u: any) => {
      if (u?.$set?.status === 'suspended') subSuspended = true;
      return { modifiedCount: 1 };
    };
    (License as any).updateMany = async (_q: any, u: any) => {
      revokedStatus = u?.$set?.revocationStatus;
      return { modifiedCount: 1 };
    };
    (AuditLog as any).create = async () => ({});

    const payload = {
      event: 'payment.dispute.lost',
      payload: {
        dispute: { entity: { id: 'disp_1', payment_id: 'pay_chargeback_1' } },
      },
    };
    const rawBody = Buffer.from(JSON.stringify(payload), 'utf8');

    try {
      await processRazorpayWebhook({
        rawBody,
        signatureHeader: signWebhookBody(rawBody),
        eventIdHeader: 'evt_disp_1',
        payload,
      });
      assert.equal(subSuspended, true);
      assert.equal(revokedStatus, 'revoked');
    } finally {
      (WebhookEvent as any).findOne = origWebhookFind;
      (WebhookEvent as any).create = origWebhookCreate;
      (Payment as any).findOne = origPaymentFindOne;
      (Subscription as any).updateOne = origSubUpdateOne;
      (License as any).updateMany = origLicUpdateMany;
      (AuditLog as any).create = origAuditCreate;
      (mongoose as any).startSession = origStartSession;
    }
  });

  it('rejects HTTP POST /api/payments/webhook with invalid signature', async () => {
    const origAudit = AuditLog.create;
    (AuditLog as any).create = async () => ({});

    let server!: http.Server;
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });

    try {
      const addr = server.address() as any;
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/payments/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': 'deadbeef'.repeat(8),
        },
        body: JSON.stringify({ event: 'subscription.charged' }),
      });
      const body = await res.json();
      assert.equal(res.status, 401);
      assert.equal(body.code, 'INVALID_WEBHOOK_SIGNATURE');
    } finally {
      (AuditLog as any).create = origAudit;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

