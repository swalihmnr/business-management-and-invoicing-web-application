import mongoose from 'mongoose';
import { Customer } from '../models/Customer';
import { Device } from '../models/Device';
import { License } from '../models/License';
import { Plan } from '../models/Plan';
import { Subscription } from '../models/Subscription';
import { AuditLog } from '../models/AuditLog';
import { ApiError } from '../utils/ApiError';
import { consumeAndVerifyDeviceProof } from './device.service';
import { issueSignedLicense, SignedLicenseEnvelope } from './licenseSigning.service';

export interface ValidateLicenseInput {
  customerId: string;
  deviceId: string;
  challengeId: string;
  signatureBase64: string;
  licenseId?: string;
  applicationVersion?: string;
  ipAddress?: string;
  correlationId?: string;
}

function isSubscriptionEntitled(
  sub: {
    status: string;
    paidThroughAt: Date;
    graceEndsAt?: Date;
  },
  now: Date
): boolean {
  if (sub.status === 'suspended' || sub.status === 'expired') {
    return false;
  }
  if (sub.status === 'trialing' || sub.status === 'active') {
    return sub.paidThroughAt.getTime() > now.getTime();
  }
  // Cancelled subscription remains valid until paidThroughAt
  if (sub.status === 'cancelled') {
    return sub.paidThroughAt.getTime() > now.getTime();
  }
  // Past due remains active only during explicit grace period
  if (sub.status === 'past_due') {
    if (sub.graceEndsAt && sub.graceEndsAt.getTime() > now.getTime()) {
      return true;
    }
    return sub.paidThroughAt.getTime() > now.getTime();
  }
  return false;
}

export async function validateLicenseOnline(input: ValidateLicenseInput) {
  const customerObjectId = new mongoose.Types.ObjectId(input.customerId);
  const now = new Date();

  const customer = await Customer.findById(customerObjectId);
  if (!customer || customer.accountStatus === 'suspended' || customer.accountStatus === 'deleted') {
    const suspensionMessage =
      customer?.suspensionReason?.trim() ||
      (customer?.accountStatus === 'deleted'
        ? 'Your account has been removed by the administrator.'
        : 'Your account has been suspended by the administrator.');
    return {
      valid: false,
      licenseStatus: 'revoked' as const,
      subscriptionStatus: 'revoked' as const,
      deviceStatus: 'revoked' as const,
      reason: suspensionMessage,
      serverTime: now.toISOString(),
    };
  }

  const device = await Device.findOne({
    customerId: customerObjectId,
    deviceId: input.deviceId.trim(),
  });

  if (!device) {
    throw ApiError.notFound('Registered device not found', 'DEVICE_NOT_FOUND');
  }

  if (device.status !== 'active') {
    return {
      valid: false,
      licenseStatus: 'revoked' as const,
      subscriptionStatus: 'unknown' as const,
      deviceStatus: device.status,
      reason:
        device.status === 'revoked'
          ? device.revocationReason || 'This device has been revoked by the administrator.'
          : `Device status is ${device.status}`,
      serverTime: now.toISOString(),
    };
  }

  // Verify proof of device private-key possession
  await consumeAndVerifyDeviceProof({
    customerId: input.customerId,
    deviceId: device.deviceId,
    devicePublicKey: device.devicePublicKey,
    challengeId: input.challengeId,
    signatureBase64: input.signatureBase64,
    expectedPurpose: 'refresh',
  });

  device.lastValidatedAt = now;
  if (input.applicationVersion) {
    device.applicationVersion = input.applicationVersion.trim();
  }
  await device.save();

  if (input.licenseId) {
    const lic = await License.findOne({
      licenseId: input.licenseId.trim(),
      customerId: customerObjectId,
      deviceId: device._id,
    });
    if (!lic) {
      return {
        valid: false,
        licenseStatus: 'not_found' as const,
        subscriptionStatus: 'unknown' as const,
        deviceStatus: device.status,
        reason: 'License record not found for this device',
        serverTime: now.toISOString(),
      };
    }
    if (lic.revocationStatus === 'revoked') {
      return {
        valid: false,
        licenseStatus: 'revoked' as const,
        subscriptionStatus: 'revoked' as const,
        deviceStatus: device.status,
        reason: lic.revocationReason || 'License has been revoked',
        serverTime: now.toISOString(),
      };
    }
  }

  const subscription = await Subscription.findOne({
    customerId: customerObjectId,
    status: { $in: ['trialing', 'active', 'past_due', 'cancelled'] },
  })
    .sort({ paidThroughAt: -1 })
    .exec();

  if (!subscription) {
    return {
      valid: false,
      licenseStatus: 'expired' as const,
      subscriptionStatus: 'expired' as const,
      deviceStatus: device.status,
      reason: 'No active or trialing subscription found',
      serverTime: now.toISOString(),
    };
  }

  const entitled = isSubscriptionEntitled(subscription, now);
  if (!entitled && subscription.status !== 'cancelled' && subscription.paidThroughAt <= now) {
    subscription.status = 'expired';
    await subscription.save();
  }

  const plan = await Plan.findById(subscription.planId).lean().exec();

  return {
    valid: entitled,
    licenseStatus: entitled ? ('active' as const) : ('expired' as const),
    subscriptionStatus: subscription.status,
    deviceStatus: device.status,
    paidThroughAt: subscription.paidThroughAt.toISOString(),
    plan: plan ? { code: plan.code, name: plan.name, features: plan.features } : null,
    serverTime: now.toISOString(),
  };
}

export async function refreshSignedLicense(input: {
  customerId: string;
  deviceId: string;
  challengeId: string;
  signatureBase64: string;
  applicationVersion?: string;
  ipAddress?: string;
  correlationId?: string;
}): Promise<{
  valid: boolean;
  signedLicense?: SignedLicenseEnvelope;
  subscriptionStatus: string;
  deviceStatus: string;
  serverTime: string;
}> {
  const customerObjectId = new mongoose.Types.ObjectId(input.customerId);
  const now = new Date();

  const customer = await Customer.findById(customerObjectId);
  if (!customer || customer.accountStatus === 'suspended' || customer.accountStatus === 'deleted') {
    throw ApiError.forbidden(
      customer?.suspensionReason?.trim() || 'Your account has been suspended by the administrator.',
      'ACCOUNT_DISABLED'
    );
  }

  const device = await Device.findOne({
    customerId: customerObjectId,
    deviceId: input.deviceId.trim(),
  });
  if (!device) {
    throw ApiError.notFound('Device not found', 'DEVICE_NOT_FOUND');
  }
  if (device.status !== 'active') {
    throw ApiError.forbidden(
      device.status === 'revoked'
        ? device.revocationReason || 'This device has been revoked by the administrator.'
        : `Device is ${device.status} and cannot refresh license`,
      'DEVICE_INACTIVE'
    );
  }

  await consumeAndVerifyDeviceProof({
    customerId: input.customerId,
    deviceId: device.deviceId,
    devicePublicKey: device.devicePublicKey,
    challengeId: input.challengeId,
    signatureBase64: input.signatureBase64,
    expectedPurpose: 'refresh',
  });

  device.lastValidatedAt = now;
  if (input.applicationVersion) {
    device.applicationVersion = input.applicationVersion.trim();
  }
  await device.save();

  const subscription = await Subscription.findOne({
    customerId: customerObjectId,
    status: { $in: ['trialing', 'active', 'past_due', 'cancelled'] },
  })
    .sort({ paidThroughAt: -1 })
    .exec();

  if (!subscription || !isSubscriptionEntitled(subscription, now)) {
    throw ApiError.forbidden(
      'Subscription has expired or is inactive; please renew or upgrade',
      'SUBSCRIPTION_INACTIVE'
    );
  }

  const plan = await Plan.findById(subscription.planId);
  if (!plan) {
    throw ApiError.notFound('Subscription plan not found', 'PLAN_NOT_FOUND');
  }

  const signedLicense = await issueSignedLicense({
    customerId: input.customerId,
    device,
    subscription,
    plan,
    supersedeExistingForDevice: true,
  });

  await AuditLog.create({
    customerId: customerObjectId,
    action: 'LICENSE_REFRESHED',
    entityType: 'License',
    entityId: signedLicense.payload.licenseId,
    metadata: {
      deviceId: device.deviceId,
      planCode: plan.code,
      offlineUntil: signedLicense.payload.offlineUntil,
    },
    correlationId: input.correlationId,
    ipAddress: input.ipAddress,
  });

  return {
    valid: true,
    signedLicense,
    subscriptionStatus: subscription.status,
    deviceStatus: device.status,
    serverTime: now.toISOString(),
  };
}

