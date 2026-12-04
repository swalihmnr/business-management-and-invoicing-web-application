import { IPlan, PlanFeatures } from '../models/Plan';
import { ISubscription } from '../models/Subscription';

export type EffectiveAccessState =
  | 'active'
  | 'trialing'
  | 'grace_period'
  | 'cancelled_active'
  | 'expired'
  | 'suspended'
  | 'unlicensed';

export interface EvaluatedEntitlement {
  entitled: boolean;
  accessState: EffectiveAccessState;
  reason?: string;
  paidThroughAt: Date | null;
  features: PlanFeatures;
}

export const NO_ENTITLEMENT_FEATURES: PlanFeatures = {
  maxInvoices: 0,
  advancedReports: false,
  customTemplates: false,
  multipleUsers: false,
  maxDevices: 1,
};

/**
 * Centralized server-side entitlement evaluation.
 * Preserves access during cancelled billing remainder (paidThroughAt) and past_due grace window.
 */
export function evaluateSubscriptionEntitlement(
  subscription: Pick<ISubscription, 'status' | 'paidThroughAt' | 'graceEndsAt'> | null,
  plan: Pick<IPlan, 'features'> | null,
  now: Date = new Date()
): EvaluatedEntitlement {
  if (!subscription || !plan) {
    return {
      entitled: false,
      accessState: 'unlicensed',
      reason: 'No subscription found',
      paidThroughAt: null,
      features: NO_ENTITLEMENT_FEATURES,
    };
  }

  if (subscription.status === 'suspended') {
    return {
      entitled: false,
      accessState: 'suspended',
      reason: 'Subscription is suspended',
      paidThroughAt: subscription.paidThroughAt,
      features: NO_ENTITLEMENT_FEATURES,
    };
  }

  const nowMs = now.getTime();
  const paidMs = subscription.paidThroughAt.getTime();

  if (subscription.status === 'active') {
    if (paidMs > nowMs) {
      return {
        entitled: true,
        accessState: 'active',
        paidThroughAt: subscription.paidThroughAt,
        features: plan.features,
      };
    }
    return {
      entitled: false,
      accessState: 'expired',
      reason: 'Subscription billing period has ended',
      paidThroughAt: subscription.paidThroughAt,
      features: NO_ENTITLEMENT_FEATURES,
    };
  }

  if (subscription.status === 'trialing') {
    if (paidMs > nowMs) {
      return {
        entitled: true,
        accessState: 'trialing',
        paidThroughAt: subscription.paidThroughAt,
        features: plan.features,
      };
    }
    return {
      entitled: false,
      accessState: 'expired',
      reason: 'Trial period has expired',
      paidThroughAt: subscription.paidThroughAt,
      features: NO_ENTITLEMENT_FEATURES,
    };
  }

  if (subscription.status === 'cancelled') {
    // Cancellation never cuts short already-paid access
    if (paidMs > nowMs) {
      return {
        entitled: true,
        accessState: 'cancelled_active',
        paidThroughAt: subscription.paidThroughAt,
        features: plan.features,
      };
    }
    return {
      entitled: false,
      accessState: 'expired',
      reason: 'Cancelled subscription billing period ended',
      paidThroughAt: subscription.paidThroughAt,
      features: NO_ENTITLEMENT_FEATURES,
    };
  }

  if (subscription.status === 'past_due') {
    const graceMs = subscription.graceEndsAt?.getTime() ?? paidMs;
    if (graceMs > nowMs) {
      return {
        entitled: true,
        accessState: 'grace_period',
        reason: 'Payment past due; active within grace period',
        paidThroughAt: subscription.paidThroughAt,
        features: plan.features,
      };
    }
    return {
      entitled: false,
      accessState: 'expired',
      reason: 'Grace period expired following payment failure',
      paidThroughAt: subscription.paidThroughAt,
      features: NO_ENTITLEMENT_FEATURES,
    };
  }

  return {
    entitled: false,
    accessState: 'expired',
    reason: 'Subscription has expired',
    paidThroughAt: subscription.paidThroughAt,
    features: NO_ENTITLEMENT_FEATURES,
  };
}

