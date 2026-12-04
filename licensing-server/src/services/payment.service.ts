import crypto from 'crypto';
import mongoose from 'mongoose';
import { env } from '../config/environment';
import { withTransaction } from '../config/database';
import { AuditLog } from '../models/AuditLog';
import { Customer } from '../models/Customer';
import { Device } from '../models/Device';
import { License } from '../models/License';
import { Payment } from '../models/Payment';
import { Plan, IPlan } from '../models/Plan';
import { LicensingSettings, getGlobalSettings } from '../models/LicensingSettings';
import { Subscription } from '../models/Subscription';
import { Trial } from '../models/Trial';
import { WebhookEvent } from '../models/WebhookEvent';
import { ApiError } from '../utils/ApiError';
import { logger } from '../utils/logger';
import { issueSignedLicense } from './licenseSigning.service';
import { markSubscriptionPastDue } from './subscription.service';

export interface RazorpayClientAdapter {
  createPlan(input: {
    period: 'monthly' | 'yearly';
    interval: number;
    name: string;
    amountPaise: number;
    currency: string;
    description: string;
  }): Promise<{ id: string }>;
  createSubscription(input: {
    planId: string;
    totalCount: number;
    customerNotify: 0 | 1;
    notes: Record<string, string>;
  }): Promise<{ id: string; short_url: string; status: string }>;
  cancelSubscription(providerSubscriptionId: string, cancelAtCycleEnd: boolean): Promise<void>;
}

function getRazorpayCredentials() {
  return {
    keyId: env.RAZORPAY_KEY_ID || process.env['RAZORPAY_KEY_ID'],
    keySecret: env.RAZORPAY_KEY_SECRET || process.env['RAZORPAY_KEY_SECRET'],
    webhookSecret: env.RAZORPAY_WEBHOOK_SECRET || process.env['RAZORPAY_WEBHOOK_SECRET'],
    planIdsJson: env.RAZORPAY_PLAN_IDS_JSON || process.env['RAZORPAY_PLAN_IDS_JSON'],
  };
}

class DefaultRazorpayClient implements RazorpayClientAdapter {
  private readonly baseUrl = 'https://api.razorpay.com/v1';

  private getAuthHeader(): string {
    const { keyId, keySecret } = getRazorpayCredentials();
    if (!keyId || !keySecret) {
      throw ApiError.badRequest(
        'Razorpay payment gateway is not configured on licensing-server',
        undefined,
        'RAZORPAY_NOT_CONFIGURED'
      );
    }
    const creds = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    return `Basic ${creds}`;
  }

  private async call<T>(path: string, body: unknown): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: this.getAuthHeader(),
      },
      body: JSON.stringify(body),
    });

    const data = (await res.json()) as any;
    if (!res.ok) {
      throw ApiError.badRequest(
        data?.error?.description || 'Razorpay API request failed',
        undefined,
        'RAZORPAY_API_ERROR'
      );
    }
    return data as T;
  }

  async createPlan(input: {
    period: 'monthly' | 'yearly';
    interval: number;
    name: string;
    amountPaise: number;
    currency: string;
    description: string;
  }) {
    return this.call<{ id: string }>('/plans', {
      period: input.period,
      interval: input.interval,
      item: {
        name: input.name,
        amount: input.amountPaise,
        currency: input.currency,
        description: input.description,
      },
    });
  }

  async createSubscription(input: {
    planId: string;
    totalCount: number;
    customerNotify: 0 | 1;
    notes: Record<string, string>;
  }) {
    return this.call<{ id: string; short_url: string; status: string }>('/subscriptions', {
      plan_id: input.planId,
      total_count: input.totalCount,
      quantity: 1,
      customer_notify: input.customerNotify,
      notes: input.notes,
    });
  }

  async cancelSubscription(providerSubscriptionId: string, cancelAtCycleEnd: boolean): Promise<void> {
    await this.call(`/subscriptions/${encodeURIComponent(providerSubscriptionId)}/cancel`, {
      cancel_at_cycle_end: cancelAtCycleEnd ? 1 : 0,
    });
  }
}

let razorpayClient: RazorpayClientAdapter = new DefaultRazorpayClient();

export function setRazorpayClientForTesting(client: RazorpayClientAdapter): void {
  razorpayClient = client;
}

export function resetRazorpayClient(): void {
  razorpayClient = new DefaultRazorpayClient();
}

export function verifyRazorpayWebhookSignature(
  rawBody: Buffer,
  signatureHeader: string | undefined,
  secret: string | undefined = getRazorpayCredentials().webhookSecret
): boolean {
  if (!secret || !signatureHeader || !rawBody || rawBody.length === 0) {
    return false;
  }

  const expected = crypto
    .createHmac('sha256', secret)
    .update(rawBody)
    .digest('hex');

  const provided = signatureHeader.trim().toLowerCase();
  if (expected.length !== provided.length) {
    return false;
  }

  try {
    return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(provided, 'hex'));
  } catch {
    return false;
  }
}

async function resolveRazorpayPlanId(plan: IPlan, billingInterval: 'month' | 'year'): Promise<string> {
  const key = `${plan.code}_${billingInterval}`;
  const { planIdsJson } = getRazorpayCredentials();
  if (planIdsJson) {
    try {
      const mapped = JSON.parse(planIdsJson) as Record<string, string>;
      if (mapped[key]) return mapped[key];
    } catch {
      // fall through to API plan creation
    }
  }

  const unitAmount = billingInterval === 'year' ? plan.annualPrice : plan.monthlyPrice;
  const created = await razorpayClient.createPlan({
    period: billingInterval === 'year' ? 'yearly' : 'monthly',
    interval: 1,
    name: `${plan.name} (${billingInterval === 'year' ? 'Annual' : 'Monthly'})`,
    amountPaise: Math.round(unitAmount * 100),
    currency: plan.currency,
    description: plan.description,
  });

  return created.id;
}

export async function createSubscriptionCheckout(input: {
  customerId: string;
  planCode: string;
  billingInterval: 'month' | 'year';
  deviceId?: string;
  correlationId?: string;
  ipAddress?: string;
}) {
  const settings = await getGlobalSettings();
  if (!settings.razorpayEnabled) {
    throw ApiError.forbidden(
      'Online Razorpay checkout is currently inactive. Please request plan approval from the administrator.',
      'RAZORPAY_DISABLED'
    );
  }

  const customerObjectId = new mongoose.Types.ObjectId(input.customerId);
  const customer = await Customer.findById(customerObjectId);
  if (!customer || customer.accountStatus === 'suspended' || customer.accountStatus === 'deleted') {
    throw ApiError.forbidden('Account is disabled or not found', 'ACCOUNT_DISABLED');
  }
  if (!customer.emailVerified) {
    throw ApiError.forbidden('Verify your email before starting a paid subscription', 'EMAIL_NOT_VERIFIED');
  }

  // Always compute plan & authoritative price from database — never trust client prices
  const plan = await Plan.findOne({ code: input.planCode.trim().toLowerCase(), isActive: true });
  if (!plan || plan.code === 'trial') {
    throw ApiError.badRequest('Selected plan is unavailable', undefined, 'INVALID_PLAN');
  }

  const amountMajor = input.billingInterval === 'year' ? plan.annualPrice : plan.monthlyPrice;
  if (amountMajor <= 0) {
    throw ApiError.badRequest('Cannot create checkout for zero-price plan', undefined, 'INVALID_PLAN');
  }

  const rzpPlanId = await resolveRazorpayPlanId(plan, input.billingInterval);
  const rzpSub = await razorpayClient.createSubscription({
    planId: rzpPlanId,
    totalCount: input.billingInterval === 'year' ? 5 : 60,
    customerNotify: 1,
    notes: {
      customerId: input.customerId,
      planCode: plan.code,
      billingInterval: input.billingInterval,
      ...(input.deviceId ? { deviceId: input.deviceId.trim() } : {}),
    },
  });

  await AuditLog.create({
    customerId: customerObjectId,
    action: 'CHECKOUT_INITIATED',
    entityType: 'Subscription',
    entityId: rzpSub.id,
    metadata: {
      planCode: plan.code,
      billingInterval: input.billingInterval,
      amount: amountMajor,
      currency: plan.currency,
      providerSubscriptionId: rzpSub.id,
    },
    correlationId: input.correlationId,
    ipAddress: input.ipAddress,
  });

  return {
    provider: 'razorpay' as const,
    providerSubscriptionId: rzpSub.id,
    checkoutUrl: rzpSub.short_url,
    keyId: getRazorpayCredentials().keyId || null,
    plan: {
      code: plan.code,
      name: plan.name,
      billingInterval: input.billingInterval,
      amount: amountMajor,
      currency: plan.currency,
    },
  };
}

export async function cancelRazorpayRemoteSubscription(providerSubscriptionId: string): Promise<void> {
  const { keyId, keySecret } = getRazorpayCredentials();
  if (!keyId || !keySecret) {
    return; // Skip remote call in local/mocked mode
  }
  await razorpayClient.cancelSubscription(providerSubscriptionId, true);
}

function computeDerivedEventId(payload: any, rawBody: Buffer): string {
  const evtName = String(payload?.event || 'unknown');
  const subId = payload?.payload?.subscription?.entity?.id || '';
  const payId = payload?.payload?.payment?.entity?.id || '';
  const refId = payload?.payload?.refund?.entity?.id || '';
  const dispId = payload?.payload?.dispute?.entity?.id || '';
  const ts = String(payload?.created_at || '');
  const bodyDigest = crypto.createHash('sha256').update(rawBody).digest('hex').slice(0, 16);
  return `${evtName}:${subId}:${payId}:${refId}:${dispId}:${ts}:${bodyDigest}`;
}

export async function processRazorpayWebhook(input: {
  rawBody: Buffer;
  signatureHeader?: string;
  eventIdHeader?: string;
  payload: any;
  correlationId?: string;
  ipAddress?: string;
}) {
  if (!verifyRazorpayWebhookSignature(input.rawBody, input.signatureHeader)) {
    await AuditLog.create({
      action: 'WEBHOOK_SIGNATURE_INVALID',
      entityType: 'WebhookEvent',
      metadata: { eventType: input.payload?.event },
      correlationId: input.correlationId,
      ipAddress: input.ipAddress,
    });
    throw ApiError.unauthorized('Invalid Razorpay webhook signature', 'INVALID_WEBHOOK_SIGNATURE');
  }

  const eventType = String(input.payload?.event || 'unknown');
  const providerEventId =
    input.eventIdHeader?.trim() || computeDerivedEventId(input.payload, input.rawBody);

  // Strict idempotency guard against duplicate deliveries and retries
  const existingEvent = await WebhookEvent.findOne({
    provider: 'razorpay',
    providerEventId,
  });

  if (existingEvent && existingEvent.processingStatus === 'processed') {
    return { duplicate: true, eventId: providerEventId, eventType };
  }

  const webhookDoc =
    existingEvent ??
    (await WebhookEvent.create({
      provider: 'razorpay',
      providerEventId,
      eventType,
      processingStatus: 'received',
      receivedAt: new Date(),
    }));

  try {
    const subEntity = input.payload?.payload?.subscription?.entity;
    const payEntity = input.payload?.payload?.payment?.entity;
    const refundEntity = input.payload?.payload?.refund?.entity;
    const disputeEntity = input.payload?.payload?.dispute?.entity;

    const providerSubscriptionId: string | undefined =
      subEntity?.id || payEntity?.subscription_id;
    const notes = {
      ...(payEntity?.notes ?? {}),
      ...(subEntity?.notes ?? {}),
    } as Record<string, string>;

    if (
      eventType === 'subscription.activated' ||
      eventType === 'subscription.charged' ||
      eventType === 'payment.captured'
    ) {
      await handleSubscriptionPaidEvent({
        eventType,
        providerSubscriptionId,
        payEntity,
        subEntity,
        notes,
        correlationId: input.correlationId,
      });
    } else if (
      eventType === 'payment.failed' ||
      eventType === 'subscription.pending' ||
      eventType === 'subscription.halted'
    ) {
      await handlePaymentFailureOrHalted({
        eventType,
        providerSubscriptionId,
        payEntity,
        notes,
        correlationId: input.correlationId,
      });
    } else if (eventType === 'subscription.cancelled') {
      await handleRemoteSubscriptionCancelled({
        providerSubscriptionId,
        correlationId: input.correlationId,
      });
    } else if (
      eventType === 'refund.processed' ||
      eventType === 'payment.refunded' ||
      eventType === 'payment.dispute.created' ||
      eventType === 'payment.dispute.lost'
    ) {
      await handleRefundOrChargeback({
        eventType,
        payEntity,
        refundEntity,
        disputeEntity,
        correlationId: input.correlationId,
      });
    } else {
      webhookDoc.processingStatus = 'ignored';
      webhookDoc.processedAt = new Date();
      await webhookDoc.save();
      return { duplicate: false, ignored: true, eventId: providerEventId, eventType };
    }

    webhookDoc.processingStatus = 'processed';
    webhookDoc.processedAt = new Date();
    await webhookDoc.save();

    return { duplicate: false, ignored: false, eventId: providerEventId, eventType };
  } catch (err) {
    webhookDoc.processingStatus = 'failed';
    webhookDoc.errorMessage = err instanceof Error ? err.message : 'Webhook processing failed';
    await webhookDoc.save();
    logger.error({ err, providerEventId, eventType }, 'Razorpay webhook processing failed');
    throw err;
  }
}

async function handleSubscriptionPaidEvent(params: {
  eventType: string;
  providerSubscriptionId?: string;
  payEntity?: any;
  subEntity?: any;
  notes: Record<string, string>;
  correlationId?: string;
}) {
  const providerPaymentId: string | undefined = params.payEntity?.id;
  if (!params.providerSubscriptionId && !params.notes.customerId) {
    throw ApiError.badRequest('Webhook missing subscription and customer reference');
  }

  await withTransaction(async (session) => {
    let sub = params.providerSubscriptionId
      ? await Subscription.findOne({ providerSubscriptionId: params.providerSubscriptionId }).session(session)
      : null;

    const customerIdStr = sub ? String(sub.customerId) : params.notes.customerId;
    if (!customerIdStr) {
      throw ApiError.badRequest('Cannot resolve customerId for paid webhook');
    }
    const customerObjectId = new mongoose.Types.ObjectId(customerIdStr);

    const planCode = (params.notes.planCode || '').toLowerCase();
    const billingInterval: 'month' | 'year' = params.notes.billingInterval === 'year' ? 'year' : 'month';

    const plan = sub
      ? await Plan.findById(sub.planId).session(session)
      : await Plan.findOne({ code: planCode, isActive: true }).session(session);

    if (!plan) {
      throw ApiError.notFound('Target subscription plan not found during webhook processing');
    }

    const expectedMajor = (sub?.billingInterval ?? billingInterval) === 'year' ? plan.annualPrice : plan.monthlyPrice;
    const paidAmountPaise = Number(params.payEntity?.amount ?? Math.round(expectedMajor * 100));
    const paidAmountMajor = paidAmountPaise / 100;

    // Server-side reconciliation guard: prevent activating Pro with tampered ₹1 payment
    if (params.payEntity && paidAmountMajor + 0.01 < expectedMajor) {
      throw ApiError.badRequest(
        `Paid amount (${paidAmountMajor}) is less than plan price (${expectedMajor})`,
        undefined,
        'PAYMENT_AMOUNT_MISMATCH'
      );
    }

    const now = new Date();
    const durationDays = (sub?.billingInterval ?? billingInterval) === 'year' ? 365 : 30;
    const rzpPeriodEnd =
      params.subEntity?.current_end && Number(params.subEntity.current_end) > 0
        ? new Date(Number(params.subEntity.current_end) * 1000)
        : null;

    if (!sub) {
      // Mark active trials/previous lapsed subs expired/converted
      await Subscription.updateMany(
        { customerId: customerObjectId, status: { $in: ['trialing', 'past_due'] } },
        { $set: { status: 'expired' } },
        { session }
      );
      await Trial.updateOne(
        { customerId: customerObjectId, status: 'active' },
        { $set: { status: 'converted' } },
        { session }
      );

      const paidThroughAt = rzpPeriodEnd ?? new Date(now.getTime() + durationDays * 86_400_000);
      const createdArr = await Subscription.create(
        [
          {
            customerId: customerObjectId,
            planId: plan._id,
            status: 'active',
            startsAt: now,
            paidThroughAt,
            nextBillingAt: paidThroughAt,
            autoRenew: true,
            paymentProvider: 'razorpay',
            providerSubscriptionId: params.providerSubscriptionId,
            providerPlanId: params.subEntity?.plan_id,
            billingInterval,
          },
        ],
        { session }
      );
      sub = createdArr[0]!;
    } else {
      const baseMs = Math.max(now.getTime(), sub.paidThroughAt.getTime());
      const extendedThrough =
        params.eventType === 'subscription.charged'
          ? rzpPeriodEnd ?? new Date(baseMs + durationDays * 86_400_000)
          : rzpPeriodEnd ?? sub.paidThroughAt;

      sub.status = 'active';
      sub.paidThroughAt = extendedThrough;
      sub.nextBillingAt = extendedThrough;
      sub.graceEndsAt = undefined;
      sub.autoRenew = true;
      await sub.save({ session });
    }

    if (providerPaymentId) {
      await Payment.updateOne(
        { provider: 'razorpay', providerPaymentId },
        {
          $set: {
            customerId: customerObjectId,
            subscriptionId: sub._id,
            provider: 'razorpay',
            providerPaymentId,
            providerSubscriptionId: params.providerSubscriptionId,
            amount: paidAmountMajor,
            currency: String(params.payEntity?.currency || plan.currency).toUpperCase(),
            status: 'captured',
            paidAt: params.payEntity?.created_at
              ? new Date(Number(params.payEntity.created_at) * 1000)
              : now,
          },
        },
        { upsert: true, session }
      );
    }

    // Issue updated signed licenses for active customer devices
    const devices = await Device.find({ customerId: customerObjectId, status: 'active' }).session(session);
    for (const device of devices) {
      await issueSignedLicense(
        {
          customerId: customerIdStr,
          device,
          subscription: sub,
          plan,
          supersedeExistingForDevice: true,
        },
        session
      );
    }

    await AuditLog.create(
      [
        {
          customerId: customerObjectId,
          action: 'PAYMENT_CAPTURED_WEBHOOK',
          entityType: 'Subscription',
          entityId: String(sub._id),
          metadata: {
            eventType: params.eventType,
            providerPaymentId,
            providerSubscriptionId: params.providerSubscriptionId,
            amount: paidAmountMajor,
            paidThroughAt: sub.paidThroughAt.toISOString(),
          },
          correlationId: params.correlationId,
        },
      ],
      { session }
    );
  });
}

async function handlePaymentFailureOrHalted(params: {
  eventType: string;
  providerSubscriptionId?: string;
  payEntity?: any;
  notes: Record<string, string>;
  correlationId?: string;
}) {
  if (!params.providerSubscriptionId) return;
  const sub = await Subscription.findOne({ providerSubscriptionId: params.providerSubscriptionId });
  if (!sub) return;

  const providerPaymentId: string | undefined = params.payEntity?.id;
  if (providerPaymentId) {
    await Payment.updateOne(
      { provider: 'razorpay', providerPaymentId },
      {
        $set: {
          customerId: sub.customerId,
          subscriptionId: sub._id,
          provider: 'razorpay',
          providerPaymentId,
          providerSubscriptionId: params.providerSubscriptionId,
          amount: Number(params.payEntity?.amount ?? 0) / 100,
          currency: String(params.payEntity?.currency || 'INR').toUpperCase(),
          status: 'failed',
          failureReason: params.payEntity?.error_description || params.eventType,
        },
      },
      { upsert: true }
    );
  }

  if (params.eventType === 'subscription.halted') {
    sub.status = 'suspended';
    await sub.save();
    await License.updateMany(
      { subscriptionId: sub._id, revocationStatus: 'active' },
      { $set: { revocationStatus: 'revoked', revokedAt: new Date(), revocationReason: 'Subscription halted due to repeated payment failures' } }
    );
  } else {
    await markSubscriptionPastDue({
      subscriptionId: String(sub._id),
      reason: params.payEntity?.error_description || 'Razorpay payment failed',
    });
  }

  await AuditLog.create({
    customerId: sub.customerId,
    action: 'PAYMENT_FAILED_WEBHOOK',
    entityType: 'Subscription',
    entityId: String(sub._id),
    metadata: {
      eventType: params.eventType,
      providerPaymentId,
      correlationId: params.correlationId,
    },
  });
}

async function handleRemoteSubscriptionCancelled(params: {
  providerSubscriptionId?: string;
  correlationId?: string;
}) {
  if (!params.providerSubscriptionId) return;
  const sub = await Subscription.findOne({ providerSubscriptionId: params.providerSubscriptionId });
  if (!sub) return;

  const now = new Date();
  sub.autoRenew = false;
  sub.cancelledAt = now;
  sub.nextBillingAt = undefined;
  sub.status = sub.paidThroughAt > now ? 'cancelled' : 'expired';
  await sub.save();

  await AuditLog.create({
    customerId: sub.customerId,
    action: 'SUBSCRIPTION_CANCELLED_WEBHOOK',
    entityType: 'Subscription',
    entityId: String(sub._id),
    metadata: { paidThroughAt: sub.paidThroughAt.toISOString() },
    correlationId: params.correlationId,
  });
}

async function handleRefundOrChargeback(params: {
  eventType: string;
  payEntity?: any;
  refundEntity?: any;
  disputeEntity?: any;
  correlationId?: string;
}) {
  const providerPaymentId: string | undefined =
    params.refundEntity?.payment_id ||
    params.disputeEntity?.payment_id ||
    params.payEntity?.id;
  if (!providerPaymentId) return;

  const payment = await Payment.findOne({ provider: 'razorpay', providerPaymentId });
  if (!payment) return;

  const isChargeback = params.eventType.includes('dispute');

  await withTransaction(async (session) => {
    payment.status = 'refunded';
    payment.refundedAt = new Date();
    payment.failureReason = isChargeback ? 'Chargeback / dispute' : 'Refund processed';
    await payment.save({ session });

    await Subscription.updateOne(
      { _id: payment.subscriptionId },
      { $set: { status: 'suspended', autoRenew: false } },
      { session }
    );

    await License.updateMany(
      { subscriptionId: payment.subscriptionId, revocationStatus: 'active' },
      {
        $set: {
          revocationStatus: 'revoked',
          revokedAt: new Date(),
          revocationReason: isChargeback ? 'Payment chargeback' : 'Payment refunded',
        },
      },
      { session }
    );

    await AuditLog.create(
      [
        {
          customerId: payment.customerId,
          action: isChargeback ? 'PAYMENT_CHARGEBACK_WEBHOOK' : 'PAYMENT_REFUNDED_WEBHOOK',
          entityType: 'Payment',
          entityId: String(payment._id),
          metadata: { providerPaymentId, eventType: params.eventType },
          correlationId: params.correlationId,
        },
      ],
      { session }
    );
  });
}
