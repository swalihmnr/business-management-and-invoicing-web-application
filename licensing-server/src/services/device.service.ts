import crypto, { KeyObject } from 'crypto';
import mongoose, { ClientSession } from 'mongoose';
import { Device, IDevice, DeviceArch, DevicePlatform } from '../models/Device';
import { DeviceChallenge } from '../models/DeviceChallenge';
import { Subscription } from '../models/Subscription';
import { Plan } from '../models/Plan';
import { License } from '../models/License';
import { AuditLog } from '../models/AuditLog';
import { getGlobalSettings } from '../models/LicensingSettings';
import { ApiError } from '../utils/ApiError';
import { generateOpaqueToken, sha256Hex } from '../utils/tokens';

const CHALLENGE_TTL_MS = 5 * 60 * 1000;

export type ChallengePurpose = 'register' | 'deactivate' | 'refresh' | 'trial';

/**
 * Parse and validate an Ed25519 SPKI public key (PEM or Base64 DER).
 * Returns normalized Base64 SPKI DER string.
 */
export function normalizeEd25519PublicKey(publicKeyInput: string): {
  normalizedBase64: string;
  keyObject: KeyObject;
} {
  const trimmed = publicKeyInput.trim();
  let keyObject: KeyObject;

  try {
    if (trimmed.includes('BEGIN PUBLIC KEY')) {
      keyObject = crypto.createPublicKey({ key: trimmed, format: 'pem', type: 'spki' });
    } else {
      const der = Buffer.from(trimmed, 'base64');
      if (der.length < 32) {
        throw new Error('Key too short');
      }
      keyObject = crypto.createPublicKey({ key: der, format: 'der', type: 'spki' });
    }
  } catch {
    throw ApiError.badRequest(
      'Invalid Ed25519 device public key (expected PEM or Base64 SPKI)',
      undefined,
      'INVALID_DEVICE_KEY'
    );
  }

  if (keyObject.asymmetricKeyType !== 'ed25519') {
    throw ApiError.badRequest(
      'Device public key must be Ed25519',
      undefined,
      'INVALID_DEVICE_KEY_ALGORITHM'
    );
  }

  const spkiDer = keyObject.export({ format: 'der', type: 'spki' }) as Buffer;
  return {
    normalizedBase64: spkiDer.toString('base64'),
    keyObject,
  };
}

export function buildDeviceChallengeMessage(input: {
  challengeId: string;
  deviceId: string;
  nonce: string;
  purpose: ChallengePurpose;
}): string {
  return `bizinvoice-device-proof:v1:${input.challengeId}:${input.deviceId}:${input.nonce}:${input.purpose}`;
}

export async function issueDeviceChallenge(input: {
  customerId: string;
  deviceId: string;
  purpose: ChallengePurpose;
}): Promise<{ challengeId: string; nonce: string; purpose: ChallengePurpose; expiresAt: Date }> {
  const challengeId = crypto.randomUUID();
  const nonce = generateOpaqueToken(32);
  const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);

  await DeviceChallenge.create({
    challengeId,
    customerId: new mongoose.Types.ObjectId(input.customerId),
    deviceId: input.deviceId.trim(),
    nonce,
    purpose: input.purpose,
    expiresAt,
  });

  return {
    challengeId,
    nonce,
    purpose: input.purpose,
    expiresAt,
  };
}

export async function consumeAndVerifyDeviceProof(input: {
  customerId: string;
  deviceId: string;
  devicePublicKey: string;
  challengeId: string;
  signatureBase64: string;
  expectedPurpose: ChallengePurpose;
}): Promise<{ normalizedPublicKey: string }> {
  const { normalizedBase64, keyObject } = normalizeEd25519PublicKey(input.devicePublicKey);

  // Atomically claim single-use challenge so concurrent replays cannot pass
  const challenge = await DeviceChallenge.findOneAndUpdate(
    {
      challengeId: input.challengeId.trim(),
      customerId: new mongoose.Types.ObjectId(input.customerId),
      deviceId: input.deviceId.trim(),
      purpose: input.expectedPurpose,
      usedAt: { $exists: false },
      expiresAt: { $gt: new Date() },
    },
    { $set: { usedAt: new Date() } },
    { new: true }
  );

  if (!challenge) {
    throw ApiError.unauthorized(
      'Invalid, expired, or already used device proof challenge',
      'INVALID_DEVICE_CHALLENGE'
    );
  }

  const message = buildDeviceChallengeMessage({
    challengeId: challenge.challengeId,
    deviceId: challenge.deviceId,
    nonce: challenge.nonce,
    purpose: challenge.purpose,
  });

  let sigBytes: Buffer;
  try {
    sigBytes = Buffer.from(input.signatureBase64.trim(), 'base64');
  } catch {
    throw ApiError.unauthorized('Malformed device proof signature', 'INVALID_DEVICE_PROOF');
  }

  const ok =
    sigBytes.length === 64 &&
    crypto.verify(null, Buffer.from(message, 'utf8'), keyObject, sigBytes);

  if (!ok) {
    throw ApiError.unauthorized(
      'Device cryptographic proof verification failed',
      'INVALID_DEVICE_PROOF'
    );
  }

  return { normalizedPublicKey: normalizedBase64 };
}

export async function getCustomerDeviceLimit(customerId: string): Promise<number> {
  const activeSub = await Subscription.findOne({
    customerId: new mongoose.Types.ObjectId(customerId),
    status: { $in: ['active', 'trialing', 'past_due', 'cancelled'] },
    paidThroughAt: { $gt: new Date() },
  })
    .sort({ paidThroughAt: -1 })
    .exec();

  if (activeSub) {
    const plan = await Plan.findById(activeSub.planId).lean().exec();
    if (plan?.features?.maxDevices && plan.features.maxDevices > 0) {
      return plan.features.maxDevices;
    }
  }

  const settings = await getGlobalSettings();
  return settings.defaultMaxDevices;
}

export async function registerOrUpdateDevice(
  input: {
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
    expectedPurpose?: ChallengePurpose;
    ipAddress?: string;
    correlationId?: string;
  },
  session?: ClientSession
): Promise<IDevice> {
  const { normalizedPublicKey } = await consumeAndVerifyDeviceProof({
    customerId: input.customerId,
    deviceId: input.deviceId,
    devicePublicKey: input.devicePublicKey,
    challengeId: input.challengeId,
    signatureBase64: input.signatureBase64,
    expectedPurpose: input.expectedPurpose ?? 'register',
  });

  const customerObjectId = new mongoose.Types.ObjectId(input.customerId);
  const installationIdHash = sha256Hex(input.installationId.trim());

  // Prevent registering a public key owned by another customer
  const keyOwner = await Device.findOne({
    devicePublicKey: normalizedPublicKey,
    customerId: { $ne: customerObjectId },
  }).session(session ?? null);

  if (keyOwner) {
    throw ApiError.conflict(
      'This device key is already bound to another account',
      'DEVICE_KEY_IN_USE'
    );
  }

  const existing = await Device.findOne({
    customerId: customerObjectId,
    deviceId: input.deviceId.trim(),
  }).session(session ?? null);

  if (existing) {
    if (existing.status === 'revoked') {
      throw ApiError.forbidden('This device has been revoked by an administrator', 'DEVICE_REVOKED');
    }

    if (existing.status === 'deactivated') {
      const limit = await getCustomerDeviceLimit(input.customerId);
      const activeCount = await Device.countDocuments({
        customerId: customerObjectId,
        status: 'active',
      }).session(session ?? null);
      if (activeCount >= limit) {
        throw ApiError.forbidden(
          `Maximum active device limit (${limit}) reached. Deactivate another device first.`,
          'DEVICE_LIMIT_REACHED'
        );
      }
    }

    existing.devicePublicKey = normalizedPublicKey;
    existing.installationIdHash = installationIdHash;
    existing.platform = input.platform;
    existing.architecture = input.architecture;
    existing.applicationVersion = input.applicationVersion.trim();
    if (input.deviceLabel) existing.deviceLabel = input.deviceLabel.trim();
    existing.status = 'active';
    existing.lastValidatedAt = new Date();
    await existing.save({ session });

    return existing;
  }

  const limit = await getCustomerDeviceLimit(input.customerId);
  const activeCount = await Device.countDocuments({
    customerId: customerObjectId,
    status: 'active',
  }).session(session ?? null);

  if (activeCount >= limit) {
    throw ApiError.forbidden(
      `Maximum active device limit (${limit}) reached. Deactivate another device first.`,
      'DEVICE_LIMIT_REACHED'
    );
  }

  const createdArr = await Device.create(
    [
      {
        customerId: customerObjectId,
        deviceId: input.deviceId.trim(),
        devicePublicKey: normalizedPublicKey,
        installationIdHash,
        platform: input.platform,
        architecture: input.architecture,
        applicationVersion: input.applicationVersion.trim(),
        deviceLabel: input.deviceLabel?.trim(),
        activatedAt: new Date(),
        lastValidatedAt: new Date(),
        status: 'active',
      },
    ],
    { session }
  );

  const created = createdArr[0]!;

  await AuditLog.create(
    [
      {
        customerId: customerObjectId,
        action: 'DEVICE_REGISTERED',
        entityType: 'Device',
        entityId: String(created._id),
        metadata: {
          deviceId: created.deviceId,
          platform: created.platform,
          architecture: created.architecture,
        },
        correlationId: input.correlationId,
        ipAddress: input.ipAddress,
      },
    ],
    { session }
  );

  return created;
}

export async function deactivateDevice(input: {
  customerId: string;
  deviceId: string;
  challengeId?: string;
  signatureBase64?: string;
  ipAddress?: string;
  correlationId?: string;
}): Promise<{ deviceId: string; status: string; revokedLicenses: number }> {
  const customerObjectId = new mongoose.Types.ObjectId(input.customerId);
  const device = await Device.findOne({
    customerId: customerObjectId,
    deviceId: input.deviceId.trim(),
  });

  if (!device) {
    throw ApiError.notFound('Device not found');
  }

  if (device.status === 'revoked') {
    throw ApiError.forbidden('Device has already been revoked by an administrator', 'DEVICE_REVOKED');
  }

  // If device proof is supplied, validate proof against stored public key
  if (input.challengeId && input.signatureBase64) {
    await consumeAndVerifyDeviceProof({
      customerId: input.customerId,
      deviceId: device.deviceId,
      devicePublicKey: device.devicePublicKey,
      challengeId: input.challengeId,
      signatureBase64: input.signatureBase64,
      expectedPurpose: 'deactivate',
    });
  }

  device.status = 'deactivated';
  await device.save();

  const licenseRes = await License.updateMany(
    {
      customerId: customerObjectId,
      deviceId: device._id,
      revocationStatus: 'active',
    },
    {
      $set: {
        revocationStatus: 'revoked',
        revokedAt: new Date(),
        revocationReason: 'Device deactivated by customer',
      },
    }
  );

  await AuditLog.create({
    customerId: customerObjectId,
    action: 'DEVICE_DEACTIVATED',
    entityType: 'Device',
    entityId: String(device._id),
    metadata: {
      deviceId: device.deviceId,
      revokedLicenses: licenseRes.modifiedCount,
    },
    correlationId: input.correlationId,
    ipAddress: input.ipAddress,
  });

  return {
    deviceId: device.deviceId,
    status: device.status,
    revokedLicenses: licenseRes.modifiedCount,
  };
}

