import mongoose from 'mongoose';
import { Plan } from '../models/Plan';
import { Subscription } from '../models/Subscription';
import { Trial } from '../models/Trial';
import { AuditLog } from '../models/AuditLog';
import { Device } from '../models/Device';
import { getGlobalSettings } from '../models/LicensingSettings';
import { withTransaction } from '../config/database';
import { ApiError } from '../utils/ApiError';
import { evaluateSubscriptionEntitlement } from './entitlement.service';
import { issueSignedLicense } from './licenseSigning.service';
import { cancelRazorpayRemoteSubscription } from './payment.service';

const DEFAULT_GRACE_PERIOD_DAYS = 3;

export async function getMySubscriptionSummary(customerId: string) {
  const customerObjectId = new mongoose.Types.ObjectId(customerId);
  const now = new Date();
  const settings = await getGlobalSettings();

  const history = await Subscription.find({ customerId: customerObjectId })
    .sort({ createdAt: -1 })
    .limit(20)
    .exec();

  const pendingRequestDoc = history.find((s) => s.status === 'pending_approval') ?? null;
  const pendingPlan = pendingRequestDoc ? await Plan.findById(pendingRequestDoc.planId).lean().exec() : null;

  const current =
    history.find((s) =>
      ['active', 'trialing', 'past_due', 'cancelled'].includes(s.status)
    ) ??
    history.find((s) => s.status !== 'pending_approval' && s.status !== 'rejected') ??
    null;

  const pendingRequest = pendingRequestDoc
    ? {
        id: String(pendingRequestDoc._id),
        status: pendingRequestDoc.status,
        billingInterval: pendingRequestDoc.billingInterval,
        requestNotes: pendingRequestDoc.requestNotes,
        requestedAt: pendingRequestDoc.createdAt,
        plan: pendingPlan ? { code: pendingPlan.code, name: pendingPlan.name } : null,
      }
    : null;

  if (!current) {
    return {
      subscription: null,
      plan: null,
      entitlement: evaluateSubscriptionEntitlement(null, null, now),
      pendingRequest,
      razorpayEnabled: settings.razorpayEnabled,
      history: [],
      serverTime: now.toISOString(),
    };
  }

  const plan = await Plan.findById(current.planId).exec();
  const entitlement = evaluateSubscriptionEntitlement(current, plan, now);

  // Auto-transition lapsed active/trialing/cancelled/past_due records once past cutoff
  if (!entitlement.entitled && current.status !== 'expired' && current.status !== 'suspended') {
    current.status = 'expired';
    await current.save();
  }

  return {
    subscription: {
      id: String(current._id),
      status: current.status,
      startsAt: current.startsAt,
      paidThroughAt: current.paidThroughAt,
      nextBillingAt: current.nextBillingAt,
      cancelledAt: current.cancelledAt,
      autoRenew: current.autoRenew,
      paymentProvider: current.paymentProvider,
      billingInterval: current.billingInterval,
      graceEndsAt: current.graceEndsAt,
    },
    plan: plan
      ? {
          id: String(plan._id),
          code: plan.code,
          name: plan.name,
          monthlyPrice: plan.monthlyPrice,
          annualPrice: plan.annualPrice,
          currency: plan.currency,
          features: plan.features,
          version: plan.version,
        }
      : null,
    entitlement,
    pendingRequest,
    razorpayEnabled: settings.razorpayEnabled,
    history: history.map((h) => ({
      id: String(h._id),
      planId: String(h.planId),
      status: h.status,
      startsAt: h.startsAt,
      paidThroughAt: h.paidThroughAt,
      cancelledAt: h.cancelledAt,
      billingInterval: h.billingInterval,
      createdAt: h.createdAt,
    })),
    serverTime: now.toISOString(),
  };
}

/**
 * Submit a manual plan upgrade/renewal request for administrator approval (when Razorpay is inactive or for offline payments).
 * Does NOT grant paid entitlements until approved by an administrator.
 */
export async function requestPlanApproval(input: {
  customerId: string;
  planCode: string;
  billingInterval: 'month' | 'year';
  notes?: string;
  correlationId?: string;
}) {
  const customerObjectId = new mongoose.Types.ObjectId(input.customerId);
  const plan = await Plan.findOne({ code: input.planCode.trim().toLowerCase(), isActive: true });
  if (!plan || plan.code === 'trial') {
    throw ApiError.badRequest('Selected plan is invalid or inactive', undefined, 'INVALID_PLAN');
  }

  const now = new Date();
  await Subscription.updateMany(
    { customerId: customerObjectId, status: 'pending_approval' },
    { $set: { status: 'rejected' } }
  );

  const reqSub = await Subscription.create({
    customerId: customerObjectId,
    planId: plan._id,
    status: 'pending_approval',
    startsAt: now,
    paidThroughAt: now,
    autoRenew: false,
    paymentProvider: 'manual',
    billingInterval: input.billingInterval,
    requestNotes: input.notes?.trim(),
  });

  await AuditLog.create({
    customerId: customerObjectId,
    action: 'SUBSCRIPTION_APPROVAL_REQUESTED',
    entityType: 'Subscription',
    entityId: String(reqSub._id),
    metadata: {
      planCode: plan.code,
      billingInterval: input.billingInterval,
      notes: input.notes?.trim(),
    },
    correlationId: input.correlationId,
  });

  return {
    id: String(reqSub._id),
    status: reqSub.status,
    billingInterval: reqSub.billingInterval,
    requestNotes: reqSub.requestNotes,
    requestedAt: reqSub.createdAt,
    plan: { code: plan.code, name: plan.name },
  };
}

/**
 * Activate, upgrade, downgrade, or renew a subscription (called after verified payment or admin action).
 */
export async function applyPaidSubscriptionChange(input: {
  customerId: string;
  planCode: string;
  billingInterval: 'month' | 'year';
  paymentProvider: 'razorpay' | 'manual';
  providerSubscriptionId?: string;
  deviceId?: string;
  administratorId?: string;
  reason?: string;
  correlationId?: string;
}) {
  const customerObjectId = new mongoose.Types.ObjectId(input.customerId);
  const targetPlan = await Plan.findOne({ code: input.planCode.trim().toLowerCase(), isActive: true });
  if (!targetPlan || targetPlan.code === 'trial') {
    throw ApiError.badRequest('Selected subscription plan is invalid or inactive', undefined, 'INVALID_PLAN');
  }

  const now = new Date();
  const durationDays = input.billingInterval === 'year' ? 365 : 30;

  const result = await withTransaction(async (session) => {
    const existing = await Subscription.findOne({
      customerId: customerObjectId,
      status: { $in: ['trialing', 'active', 'past_due', 'cancelled'] },
    })
      .sort({ paidThroughAt: -1 })
      .session(session);

    let startsAt = now;
    let paidThroughAt = new Date(now.getTime() + durationDays * 86_400_000);

    if (existing) {
      if (existing.status === 'trialing') {
        existing.status = 'expired';
        await existing.save({ session });
        await Trial.updateOne(
          { customerId: customerObjectId, status: 'active' },
          { $set: { status: 'converted' } },
          { session }
        );
      } else if (existing.paidThroughAt > now) {
        // Renewal/upgrade preserves remaining period when renewing same or upgrading
        const isRenewal = String(existing.planId) === String(targetPlan._id);
        if (isRenewal) {
          startsAt = existing.startsAt;
          paidThroughAt = new Date(existing.paidThroughAt.getTime() + durationDays * 86_400_000);
        }
        existing.status = 'expired';
        await existing.save({ session });
      } else {
        existing.status = 'expired';
        await existing.save({ session });
      }
    }

    const [created] = await Subscription.create(
      [
        {
          customerId: customerObjectId,
          planId: targetPlan._id,
          status: 'active',
          startsAt,
          paidThroughAt,
          nextBillingAt: paidThroughAt,
          autoRenew: input.paymentProvider === 'razorpay',
          paymentProvider: input.paymentProvider,
          providerSubscriptionId: input.providerSubscriptionId,
          billingInterval: input.billingInterval,
        },
      ],
      { session }
    );

    await AuditLog.create(
      [
        {
          administratorId: input.administratorId
            ? new mongoose.Types.ObjectId(input.administratorId)
            : undefined,
          customerId: customerObjectId,
          action: 'SUBSCRIPTION_ACTIVATED',
          entityType: 'Subscription',
          entityId: String(created!._id),
          reason: input.reason,
          metadata: {
            planCode: targetPlan.code,
            billingInterval: input.billingInterval,
            paidThroughAt: paidThroughAt.toISOString(),
          },
          correlationId: input.correlationId,
        },
      ],
      { session }
    );

    let signedLicense = null;
    if (input.deviceId) {
      const device = await Device.findOne({
        customerId: customerObjectId,
        deviceId: input.deviceId.trim(),
        status: 'active',
      }).session(session);
      if (device) {
        signedLicense = await issueSignedLicense(
          {
            customerId: input.customerId,
            device,
            subscription: created!,
            plan: targetPlan,
          },
          session
        );
      }
    }

    return { subscription: created!, plan: targetPlan, signedLicense };
  });

  return result;
}

/**
 * Cancel auto-renewal while preserving paidThroughAt for paid subscriptions.
 */
export async function cancelMySubscription(input: {
  customerId: string;
  reason?: string;
  correlationId?: string;
  ipAddress?: string;
}) {
  const customerObjectId = new mongoose.Types.ObjectId(input.customerId);
  const now = new Date();

  const subscription = await Subscription.findOne({
    customerId: customerObjectId,
    status: { $in: ['active', 'trialing', 'past_due'] },
  })
    .sort({ paidThroughAt: -1 })
    .exec();

  if (!subscription) {
    throw ApiError.notFound('No active subscription to cancel', 'SUBSCRIPTION_NOT_FOUND');
  }

  if (subscription.paymentProvider === 'razorpay' && subscription.providerSubscriptionId) {
    await cancelRazorpayRemoteSubscription(subscription.providerSubscriptionId);
  }

  subscription.autoRenew = false;
  subscription.cancelledAt = now;
  subscription.nextBillingAt = undefined;
  // Paid subscriptions keep status 'cancelled' until paidThroughAt; entitlement remains valid until paidThroughAt!
  subscription.status = subscription.paidThroughAt > now ? 'cancelled' : 'expired';
  await subscription.save();

  await AuditLog.create({
    customerId: customerObjectId,
    action: 'SUBSCRIPTION_CANCELLED',
    entityType: 'Subscription',
    entityId: String(subscription._id),
    reason: input.reason || 'Customer requested cancellation',
    metadata: {
      paidThroughAt: subscription.paidThroughAt.toISOString(),
      statusAfterCancel: subscription.status,
    },
    correlationId: input.correlationId,
    ipAddress: input.ipAddress,
  });

  return {
    id: String(subscription._id),
    status: subscription.status,
    autoRenew: subscription.autoRenew,
    cancelledAt: subscription.cancelledAt,
    paidThroughAt: subscription.paidThroughAt,
    accessPreservedUntil: subscription.paidThroughAt > now ? subscription.paidThroughAt : null,
  };
}

/**
 * Transition subscription into past_due with grace window after payment failure.
 */
export async function markSubscriptionPastDue(input: {
  subscriptionId: string;
  graceDays?: number;
  reason?: string;
}) {
  const sub = await Subscription.findById(input.subscriptionId);
  if (!sub) throw ApiError.notFound('Subscription not found');

  const now = new Date();
  const graceDays = input.graceDays ?? DEFAULT_GRACE_PERIOD_DAYS;
  const graceEndsAt = new Date(
    Math.max(sub.paidThroughAt.getTime(), now.getTime()) + graceDays * 86_400_000
  );

  sub.status = 'past_due';
  sub.graceEndsAt = graceEndsAt;
  await sub.save();

  await AuditLog.create({
    customerId: sub.customerId,
    action: 'SUBSCRIPTION_PAST_DUE',
    entityType: 'Subscription',
    entityId: String(sub._id),
    reason: input.reason || 'Payment failed',
    metadata: { graceEndsAt: graceEndsAt.toISOString() },
  });

  return sub;
}

