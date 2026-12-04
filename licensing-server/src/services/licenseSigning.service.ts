import crypto from 'crypto';
import mongoose, { ClientSession } from 'mongoose';
import { IDevice } from '../models/Device';
import { IPlan, PlanFeatures } from '../models/Plan';
import { ISubscription } from '../models/Subscription';
import { License } from '../models/License';
import { getGlobalSettings } from '../models/LicensingSettings';
import { loadSigningKeys } from '../config/keys';
import { buildLicenseSigningBytes } from '../utils/canonicalJson';

export const CURRENT_LICENSE_VERSION = 1;

export interface SignedLicensePayload {
  licenseId: string;
  customerId: string;
  deviceId: string;
  plan: {
    code: string;
    name: string;
    version: number;
  };
  issuedAt: string;
  expiresAt: string;
  offlineUntil: string;
  features: PlanFeatures;
  licenseVersion: number;
  keyId: string;
}

export interface SignedLicenseEnvelope {
  format: 'BIZINVOICE_LICENSE_V1';
  payload: SignedLicensePayload;
  signature: string;
}

export function computeOfflineUntil(issuedAt: Date, expiresAt: Date, maxOfflineLeaseDays: number): Date {
  const leaseCap = new Date(issuedAt.getTime() + maxOfflineLeaseDays * 24 * 60 * 60 * 1000);
  // Offline lease must never exceed paidThroughAt / expiresAt
  return leaseCap.getTime() <= expiresAt.getTime() ? leaseCap : expiresAt;
}

export function signLicensePayload(payload: SignedLicensePayload): SignedLicenseEnvelope {
  const keys = loadSigningKeys();
  const signingBytes = buildLicenseSigningBytes(payload);
  const sig = crypto.sign(null, signingBytes, keys.privateKey);

  return {
    format: 'BIZINVOICE_LICENSE_V1',
    payload,
    signature: sig.toString('base64'),
  };
}

export function verifySignedLicenseEnvelope(
  envelope: SignedLicenseEnvelope,
  publicKeysPemOverride?: Record<string, string>
): { valid: boolean; reason?: string } {
  if (!envelope || envelope.format !== 'BIZINVOICE_LICENSE_V1' || !envelope.payload || !envelope.signature) {
    return { valid: false, reason: 'MALFORMED_ENVELOPE' };
  }

  const keyId = envelope.payload.keyId;
  const publicKeys = publicKeysPemOverride ?? loadSigningKeys().publicKeysPem;
  const pem = publicKeys[keyId];
  if (!pem) {
    return { valid: false, reason: 'UNKNOWN_KEY_ID' };
  }

  try {
    const pubKey = crypto.createPublicKey({ key: pem, format: 'pem' });
    const sigBytes = Buffer.from(envelope.signature, 'base64');
    if (sigBytes.length !== 64) {
      return { valid: false, reason: 'INVALID_SIGNATURE_LENGTH' };
    }
    const signingBytes = buildLicenseSigningBytes(envelope.payload);
    const verified = crypto.verify(null, signingBytes, pubKey, sigBytes);
    return verified ? { valid: true } : { valid: false, reason: 'INVALID_SIGNATURE' };
  } catch {
    return { valid: false, reason: 'VERIFICATION_ERROR' };
  }
}

export async function issueSignedLicense(
  input: {
    customerId: string;
    device: IDevice;
    subscription: ISubscription;
    plan: IPlan;
    supersedeExistingForDevice?: boolean;
  },
  session?: ClientSession
): Promise<SignedLicenseEnvelope> {
  const settings = await getGlobalSettings();
  const keys = loadSigningKeys();

  const issuedAt = new Date();
  const expiresAt = new Date(input.subscription.paidThroughAt);
  const offlineUntil = computeOfflineUntil(issuedAt, expiresAt, settings.maxOfflineLeaseDays);
  const licenseId = `lic_${crypto.randomUUID()}`;

  const customerObjectId = new mongoose.Types.ObjectId(input.customerId);

  if (input.supersedeExistingForDevice !== false) {
    await License.updateMany(
      {
        customerId: customerObjectId,
        deviceId: input.device._id,
        revocationStatus: 'active',
      },
      { $set: { revocationStatus: 'superseded' } },
      { session }
    );
  }

  await License.create(
    [
      {
        licenseId,
        customerId: customerObjectId,
        deviceId: input.device._id,
        subscriptionId: input.subscription._id,
        planId: input.plan._id,
        licenseVersion: CURRENT_LICENSE_VERSION,
        issuedAt,
        expiresAt,
        offlineUntil,
        keyId: keys.activeKeyId,
        revocationStatus: 'active',
      },
    ],
    { session }
  );

  const payload: SignedLicensePayload = {
    licenseId,
    customerId: input.customerId,
    deviceId: input.device.deviceId,
    plan: {
      code: input.plan.code,
      name: input.plan.name,
      version: input.plan.version ?? 1,
    },
    issuedAt: issuedAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
    offlineUntil: offlineUntil.toISOString(),
    features: {
      maxInvoices: input.plan.features.maxInvoices,
      advancedReports: input.plan.features.advancedReports,
      customTemplates: input.plan.features.customTemplates,
      multipleUsers: input.plan.features.multipleUsers,
      maxDevices: input.plan.features.maxDevices,
    },
    licenseVersion: CURRENT_LICENSE_VERSION,
    keyId: keys.activeKeyId,
  };

  return signLicensePayload(payload);
}

