import crypto from 'crypto';
import { buildLicenseSigningBytes } from './canonical-json';
import { resolvePublicKeyRing } from './public-keys';

export const MAX_SUPPORTED_LICENSE_VERSION = 1;

export interface LicenseFeatures {
  maxInvoices: number;
  advancedReports: boolean;
  customTemplates: boolean;
  multipleUsers: boolean;
  maxDevices: number;
}

export interface LicensePayload {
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
  features: LicenseFeatures;
  licenseVersion: number;
  keyId: string;
}

export interface SignedLicenseEnvelope {
  format: 'BIZINVOICE_LICENSE_V1';
  payload: LicensePayload;
  signature: string;
}

export type LicenseVerificationErrorCode =
  | 'UNSIGNED_OR_MALFORMED'
  | 'UNSUPPORTED_LICENSE_VERSION'
  | 'UNKNOWN_KEY_ID'
  | 'INVALID_SIGNATURE'
  | 'DEVICE_MISMATCH'
  | 'INVALID_TIMESTAMPS'
  | 'LICENSE_EXPIRED'
  | 'OFFLINE_LEASE_EXPIRED'
  | 'INVALID_FEATURES';

export interface VerifyLicenseResult {
  valid: boolean;
  reason?: LicenseVerificationErrorCode;
  message?: string;
  payload?: LicensePayload;
}

function isValidFeatures(f: unknown): f is LicenseFeatures {
  if (!f || typeof f !== 'object') return false;
  const x = f as Record<string, unknown>;
  return (
    typeof x.maxInvoices === 'number' &&
    Number.isInteger(x.maxInvoices) &&
    x.maxInvoices >= -1 &&
    typeof x.advancedReports === 'boolean' &&
    typeof x.customTemplates === 'boolean' &&
    typeof x.multipleUsers === 'boolean' &&
    typeof x.maxDevices === 'number' &&
    Number.isInteger(x.maxDevices) &&
    x.maxDevices >= 1
  );
}

/**
 * Cryptographically verify a signed license envelope offline or online.
 * Rejects unsigned JSON, modified payloads, wrong devices, unsupported versions,
 * unknown keyIds, expired licenses, and expired offline leases.
 */
export function verifySignedLicense(
  envelope: unknown,
  options: {
    expectedDeviceId: string;
    now?: Date;
    publicKeysOverride?: Record<string, string>;
    enforceOfflineLease?: boolean;
  }
): VerifyLicenseResult {
  if (!envelope || typeof envelope !== 'object') {
    return {
      valid: false,
      reason: 'UNSIGNED_OR_MALFORMED',
      message: 'License payload is missing or not an object',
    };
  }

  const envObj = envelope as Partial<SignedLicenseEnvelope>;
  if (
    envObj.format !== 'BIZINVOICE_LICENSE_V1' ||
    !envObj.payload ||
    typeof envObj.payload !== 'object' ||
    typeof envObj.signature !== 'string' ||
    !envObj.signature
  ) {
    return {
      valid: false,
      reason: 'UNSIGNED_OR_MALFORMED',
      message: 'Unsigned or malformed license envelope',
    };
  }

  const payload = envObj.payload;
  if (
    typeof payload.licenseId !== 'string' ||
    typeof payload.customerId !== 'string' ||
    typeof payload.deviceId !== 'string' ||
    typeof payload.keyId !== 'string' ||
    typeof payload.issuedAt !== 'string' ||
    typeof payload.expiresAt !== 'string' ||
    typeof payload.offlineUntil !== 'string' ||
    typeof payload.licenseVersion !== 'number' ||
    !payload.plan ||
    typeof payload.plan.code !== 'string' ||
    typeof payload.plan.name !== 'string'
  ) {
    return {
      valid: false,
      reason: 'UNSIGNED_OR_MALFORMED',
      message: 'Incomplete license payload fields',
    };
  }

  if (payload.licenseVersion < 1 || payload.licenseVersion > MAX_SUPPORTED_LICENSE_VERSION) {
    return {
      valid: false,
      reason: 'UNSUPPORTED_LICENSE_VERSION',
      message: `Unsupported licenseVersion ${payload.licenseVersion}`,
    };
  }

  if (!isValidFeatures(payload.features)) {
    return {
      valid: false,
      reason: 'INVALID_FEATURES',
      message: 'License feature entitlements are invalid',
    };
  }

  const keyRing = resolvePublicKeyRing(options.publicKeysOverride);
  const publicKeyPem = keyRing[payload.keyId];
  if (!publicKeyPem) {
    return {
      valid: false,
      reason: 'UNKNOWN_KEY_ID',
      message: `Unknown signing keyId "${payload.keyId}"`,
    };
  }

  try {
    const publicKey = crypto.createPublicKey({ key: publicKeyPem, format: 'pem' });
    if (publicKey.asymmetricKeyType !== 'ed25519') {
      return {
        valid: false,
        reason: 'INVALID_SIGNATURE',
        message: 'Verification key is not Ed25519',
      };
    }

    const sigBytes = Buffer.from(envObj.signature, 'base64');
    if (sigBytes.length !== 64) {
      return {
        valid: false,
        reason: 'INVALID_SIGNATURE',
        message: 'Invalid Ed25519 signature length',
      };
    }

    const signingBytes = buildLicenseSigningBytes(payload);
    const sigOk = crypto.verify(null, signingBytes, publicKey, sigBytes);
    if (!sigOk) {
      return {
        valid: false,
        reason: 'INVALID_SIGNATURE',
        message: 'License digital signature verification failed',
      };
    }
  } catch {
    return {
      valid: false,
      reason: 'INVALID_SIGNATURE',
      message: 'Failed to verify license signature',
    };
  }

  if (payload.deviceId !== options.expectedDeviceId) {
    return {
      valid: false,
      reason: 'DEVICE_MISMATCH',
      message: 'License is bound to a different device',
    };
  }

  const issuedMs = Date.parse(payload.issuedAt);
  const expiresMs = Date.parse(payload.expiresAt);
  const offlineUntilMs = Date.parse(payload.offlineUntil);

  if (
    Number.isNaN(issuedMs) ||
    Number.isNaN(expiresMs) ||
    Number.isNaN(offlineUntilMs) ||
    expiresMs < issuedMs ||
    offlineUntilMs > expiresMs
  ) {
    return {
      valid: false,
      reason: 'INVALID_TIMESTAMPS',
      message: 'License timestamps are invalid or inconsistent',
    };
  }

  const nowMs = (options.now ?? new Date()).getTime();
  if (nowMs >= expiresMs) {
    return {
      valid: false,
      reason: 'LICENSE_EXPIRED',
      message: 'License has expired',
      payload,
    };
  }

  if (options.enforceOfflineLease !== false && nowMs >= offlineUntilMs) {
    return {
      valid: false,
      reason: 'OFFLINE_LEASE_EXPIRED',
      message: 'Offline verification lease expired; connect to the internet to refresh license',
      payload,
    };
  }

  return {
    valid: true,
    payload,
  };
}

