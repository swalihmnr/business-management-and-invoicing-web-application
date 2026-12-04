import mongoose from 'mongoose';
import { Customer } from '../models/Customer';
import { Device, DeviceArch, DevicePlatform } from '../models/Device';
import { Plan } from '../models/Plan';
import { Subscription } from '../models/Subscription';
import { Trial } from '../models/Trial';
import { AuditLog } from '../models/AuditLog';
import { getGlobalSettings } from '../models/LicensingSettings';
import { withTransaction } from '../config/database';
import { ApiError } from '../utils/ApiError';
import { sha256Hex } from '../utils/tokens';
import { normalizeEd25519PublicKey, registerOrUpdateDevice } from './device.service';
import { issueSignedLicense } from './licenseSigning.service';

export interface ActivateTrialInput {
  customerId: string;
  deviceId: string;
  devicePublicKey: string;
  installationId: string;
  platform: DevicePlatform;
  architecture: DeviceArch;
  applicationVersion: string;
  deviceLabel?: string;
  challengeId: string;
  signatureBase64: string;
  ipAddress?: string;
  correlationId?: string;
}

export async function activateTrial(input: ActivateTrialInput) {
  const customerObjectId = new mongoose.Types.ObjectId(input.customerId);
  const customer = await Customer.findById(customerObjectId);

  if (!customer || customer.accountStatus === 'suspended' || customer.accountStatus === 'deleted') {
    throw ApiError.forbidden('Account is disabled or not found', 'ACCOUNT_DISABLED');
  }

  if (!customer.emailVerified) {
    throw ApiError.forbidden(
      'Verify your email address before activating a free trial',
      'EMAIL_NOT_VERIFIED'
    );
  }

  const existingTrial = await Trial.findOne({ customerId: customerObjectId });
  if (existingTrial) {
    throw ApiError.conflict(
      'Free trial has already been used for this account',
      'TRIAL_ALREADY_USED'
    );
  }

  const settings = await getGlobalSettings();
  const installationIdHash = sha256Hex(input.installationId.trim());
  const { normalizedBase64 } = normalizeEd25519PublicKey(input.devicePublicKey);

  // Privacy-preserving abuse checks (no hardware fingerprint scraping or MAC dependency)
  const installationTrialsCount = await Trial.countDocuments({ installationIdHash });
  if (installationTrialsCount >= settings.maxTrialsPerInstallation) {
    await AuditLog.create({
      customerId: customerObjectId,
      action: 'TRIAL_ABUSE_BLOCKED',
      entityType: 'Trial',
      metadata: { reason: 'installation_limit', installationTrialsCount },
      correlationId: input.correlationId,
      ipAddress: input.ipAddress,
    });
    throw ApiError.forbidden(
      'This installation is not eligible for another free trial',
      'TRIAL_INELIGIBLE'
    );
  }

  const priorDevice = await Device.findOne({
    devicePublicKey: normalizedBase64,
    customerId: { $ne: customerObjectId },
  });
  if (priorDevice) {
    throw ApiError.forbidden(
      'This device key is already associated with another customer account',
      'TRIAL_INELIGIBLE'
    );
  }

  const trialPlan = await Plan.findOne({ code: 'trial', isActive: true });
  if (!trialPlan) {
    throw ApiError.badRequest(
      'Trial plan is currently unavailable; contact support',
      undefined,
      'TRIAL_PLAN_MISSING'
    );
  }

  const result = await withTransaction(async (session) => {
    const device = await registerOrUpdateDevice(
      {
        ...input,
        expectedPurpose: 'trial',
      },
      session
    );

    const startedAt = new Date(); // Authoritative server timestamp
    const durationDays = settings.defaultTrialDays;
    const expiresAt = new Date(startedAt.getTime() + durationDays * 24 * 60 * 60 * 1000);

    const [trial] = await Trial.create(
      [
        {
          customerId: customerObjectId,
          status: 'active',
          startedAt,
          expiresAt,
          activationDeviceId: device._id,
          installationIdHash,
          eligibilityStatus: 'used',
          durationDays,
        },
      ],
      { session }
    );

    const [subscription] = await Subscription.create(
      [
        {
          customerId: customerObjectId,
          planId: trialPlan._id,
          status: 'trialing',
          startsAt: startedAt,
          paidThroughAt: expiresAt,
          autoRenew: false,
          paymentProvider: 'none',
          billingInterval: 'trial',
        },
      ],
      { session }
    );

    const signedLicense = await issueSignedLicense(
      {
        customerId: input.customerId,
        device,
        subscription: subscription!,
        plan: trialPlan,
        supersedeExistingForDevice: true,
      },
      session
    );

    await AuditLog.create(
      [
        {
          customerId: customerObjectId,
          action: 'TRIAL_ACTIVATED',
          entityType: 'Trial',
          entityId: String(trial!._id),
          metadata: {
            durationDays,
            expiresAt: expiresAt.toISOString(),
            deviceId: device.deviceId,
            platform: device.platform,
            licenseId: signedLicense.payload.licenseId,
          },
          correlationId: input.correlationId,
          ipAddress: input.ipAddress,
        },
      ],
      { session }
    );

    return {
      trial: trial!,
      subscription: subscription!,
      device,
      plan: trialPlan,
      signedLicense,
    };
  });

  return {
    trial: {
      id: String(result.trial._id),
      status: result.trial.status,
      startedAt: result.trial.startedAt,
      expiresAt: result.trial.expiresAt,
      durationDays: result.trial.durationDays,
      eligibilityStatus: result.trial.eligibilityStatus,
    },
    subscription: {
      id: String(result.subscription._id),
      status: result.subscription.status,
      startsAt: result.subscription.startsAt,
      paidThroughAt: result.subscription.paidThroughAt,
      plan: {
        code: result.plan.code,
        name: result.plan.name,
        features: result.plan.features,
      },
    },
    device: {
      id: String(result.device._id),
      deviceId: result.device.deviceId,
      platform: result.device.platform,
      architecture: result.device.architecture,
      status: result.device.status,
    },
    signedLicense: result.signedLicense,
    serverTime: new Date().toISOString(),
  };
}

export async function getTrialStatus(customerId: string) {
  const customerObjectId = new mongoose.Types.ObjectId(customerId);
  const trial = await Trial.findOne({ customerId: customerObjectId });

  if (!trial) {
    return {
      hasTrial: false,
      eligible: true,
      status: 'none' as const,
      serverTime: new Date().toISOString(),
    };
  }

  const now = new Date();
  let effectiveStatus = trial.status;

  if (trial.status === 'active' && now >= trial.expiresAt) {
    effectiveStatus = 'expired';
    trial.status = 'expired';
    await trial.save();

    await Subscription.updateMany(
      {
        customerId: customerObjectId,
        status: 'trialing',
        paidThroughAt: { $lte: now },
      },
      { $set: { status: 'expired' } }
    );
  }

  const remainingMs = Math.max(0, trial.expiresAt.getTime() - now.getTime());
  const remainingDays = Math.ceil(remainingMs / (24 * 60 * 60 * 1000));

  return {
    hasTrial: true,
    eligible: false,
    id: String(trial._id),
    status: effectiveStatus,
    startedAt: trial.startedAt,
    expiresAt: trial.expiresAt,
    durationDays: trial.durationDays,
    remainingMs,
    remainingDays,
    isExpired: effectiveStatus === 'expired' || now >= trial.expiresAt,
    serverTime: now.toISOString(),
  };
}

