import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Prisma } from '@prisma/client';
import { ApiError } from '../utils/ApiError';

export interface BackendLicenseFeatures {
  maxInvoices: number;
  advancedReports: boolean;
  customTemplates: boolean;
  multipleUsers: boolean;
  maxDevices: number;
}

export interface EvaluatedBackendEntitlement {
  enforced: boolean;
  valid: boolean;
  reason?: string;
  planCode: string | null;
  features: BackendLicenseFeatures;
}

const UNLIMITED_FEATURES: BackendLicenseFeatures = {
  maxInvoices: -1,
  advancedReports: true,
  customTemplates: true,
  multipleUsers: true,
  maxDevices: 99,
};

const DENIED_FEATURES: BackendLicenseFeatures = {
  maxInvoices: 0,
  advancedReports: false,
  customTemplates: false,
  multipleUsers: false,
  maxDevices: 1,
};

const DOMAIN_PREFIX = 'BIZINVOICE_LICENSE_V1\n';

function canonicalize(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => (item === undefined ? null : canonicalize(item)));
  }
  const rec = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(rec).sort()) {
    if (rec[key] !== undefined) {
      sorted[key] = canonicalize(rec[key]);
    }
  }
  return sorted;
}

export function isLicenseEnforcementEnabled(): boolean {
  return process.env['BIZINVOICE_LICENSE_ENFORCEMENT'] === 'true';
}

function loadPublicKeys(licenseDir?: string): Record<string, string> {
  const keys: Record<string, string> = {};

  const envJson = process.env['BIZINVOICE_LICENSE_PUBLIC_KEYS_JSON'];
  if (envJson) {
    try {
      Object.assign(keys, JSON.parse(envJson));
    } catch {
      // ignore invalid JSON
    }
  }

  if (licenseDir) {
    const cachePath = path.join(licenseDir, 'public-keys.cache.json');
    if (fs.existsSync(cachePath)) {
      try {
        Object.assign(keys, JSON.parse(fs.readFileSync(cachePath, 'utf8')));
      } catch {
        // ignore corrupt cache
      }
    }
  }

  return keys;
}

/**
 * Evaluate license entitlements directly from the Ed25519-signed license envelope on disk.
 * Never trusts unsigned JSON payloads.
 */
export function evaluateLocalLicenseEntitlement(now: Date = new Date()): EvaluatedBackendEntitlement {
  if (!isLicenseEnforcementEnabled()) {
    return {
      enforced: false,
      valid: true,
      planCode: 'web-unrestricted',
      features: UNLIMITED_FEATURES,
    };
  }

  const licenseDir = process.env['BIZINVOICE_LICENSE_DIR'];
  if (!licenseDir) {
    return {
      enforced: true,
      valid: false,
      reason: 'Licensing directory not configured',
      planCode: null,
      features: DENIED_FEATURES,
    };
  }

  const identityPath = path.join(licenseDir, 'device-identity.json');
  const licensePath = path.join(licenseDir, 'license.signed.json');
  const revokedPath = path.join(licenseDir, 'revocation-state.json');

  if (fs.existsSync(revokedPath)) {
    try {
      const revoked = JSON.parse(fs.readFileSync(revokedPath, 'utf8')) as { reason?: string };
      return {
        enforced: true,
        valid: false,
        reason:
          revoked.reason?.trim() ||
          'Your account or license has been suspended or revoked by the administrator.',
        planCode: null,
        features: DENIED_FEATURES,
      };
    } catch {
      return {
        enforced: true,
        valid: false,
        reason: 'Your account or license has been suspended or revoked by the administrator.',
        planCode: null,
        features: DENIED_FEATURES,
      };
    }
  }

  if (!fs.existsSync(identityPath) || !fs.existsSync(licensePath)) {
    return {
      enforced: true,
      valid: false,
      reason: 'No active signed license found on this device. Activate a free trial or subscription.',
      planCode: null,
      features: DENIED_FEATURES,
    };
  }

  try {
    const identity = JSON.parse(fs.readFileSync(identityPath, 'utf8')) as { deviceId?: string };
    const envelope = JSON.parse(fs.readFileSync(licensePath, 'utf8')) as {
      format?: string;
      payload?: any;
      signature?: string;
    };

    if (
      envelope.format !== 'BIZINVOICE_LICENSE_V1' ||
      !envelope.payload ||
      typeof envelope.signature !== 'string'
    ) {
      return {
        enforced: true,
        valid: false,
        reason: 'Malformed signed license envelope',
        planCode: null,
        features: DENIED_FEATURES,
      };
    }

    const payload = envelope.payload;
    if (
      typeof payload.licenseVersion !== 'number' ||
      payload.licenseVersion < 1 ||
      payload.licenseVersion > 1
    ) {
      return {
        enforced: true,
        valid: false,
        reason: 'Unsupported license version',
        planCode: null,
        features: DENIED_FEATURES,
      };
    }

    const keyRing = loadPublicKeys(licenseDir);
    const pem = keyRing[String(payload.keyId)];
    if (!pem) {
      return {
        enforced: true,
        valid: false,
        reason: 'Unknown license signing key ID',
        planCode: null,
        features: DENIED_FEATURES,
      };
    }

    const pubKey = crypto.createPublicKey({ key: pem, format: 'pem' });
    const sigBytes = Buffer.from(envelope.signature, 'base64');
    const signingBytes = Buffer.from(DOMAIN_PREFIX + JSON.stringify(canonicalize(payload)), 'utf8');
    if (sigBytes.length !== 64 || !crypto.verify(null, signingBytes, pubKey, sigBytes)) {
      return {
        enforced: true,
        valid: false,
        reason: 'License cryptographic signature verification failed',
        planCode: null,
        features: DENIED_FEATURES,
      };
    }

    if (!identity.deviceId || payload.deviceId !== identity.deviceId) {
      return {
        enforced: true,
        valid: false,
        reason: 'License is bound to a different device',
        planCode: null,
        features: DENIED_FEATURES,
      };
    }

    const issuedMs = Date.parse(payload.issuedAt);
    const expiresMs = Date.parse(payload.expiresAt);
    const offlineMs = Date.parse(payload.offlineUntil);
    const nowMs = now.getTime();

    if (
      Number.isNaN(issuedMs) ||
      Number.isNaN(expiresMs) ||
      Number.isNaN(offlineMs) ||
      expiresMs < issuedMs ||
      offlineMs > expiresMs
    ) {
      return {
        enforced: true,
        valid: false,
        reason: 'Invalid license timestamps',
        planCode: null,
        features: DENIED_FEATURES,
      };
    }

    if (nowMs >= expiresMs) {
      return {
        enforced: true,
        valid: false,
        reason: 'Your subscription or trial has expired. Existing data remains accessible in read-only mode.',
        planCode: payload.plan?.code ?? null,
        features: DENIED_FEATURES,
      };
    }

    if (nowMs >= offlineMs) {
      return {
        enforced: true,
        valid: false,
        reason: 'Offline lease expired. Please connect to the internet to refresh your license.',
        planCode: payload.plan?.code ?? null,
        features: DENIED_FEATURES,
      };
    }

    return {
      enforced: true,
      valid: true,
      planCode: payload.plan?.code ?? null,
      features: {
        maxInvoices: Number(payload.features?.maxInvoices ?? 0),
        advancedReports: Boolean(payload.features?.advancedReports),
        customTemplates: Boolean(payload.features?.customTemplates),
        multipleUsers: Boolean(payload.features?.multipleUsers),
        maxDevices: Number(payload.features?.maxDevices ?? 1),
      },
    };
  } catch {
    return {
      enforced: true,
      valid: false,
      reason: 'Failed to validate local license',
      planCode: null,
      features: DENIED_FEATURES,
    };
  }
}

/**
 * Atomic invoice-limit check executed inside Prisma's invoice creation transaction.
 * Locks the Business row with SELECT ... FOR UPDATE so concurrent requests serialize cleanly.
 */
export async function enforceInvoiceCreationInTransaction(
  businessId: string,
  tx: Prisma.TransactionClient
): Promise<void> {
  const entitlement = evaluateLocalLicenseEntitlement();
  if (!entitlement.enforced) {
    return;
  }

  if (!entitlement.valid) {
    throw ApiError.forbidden(
      entitlement.reason || 'An active license is required to create new invoices.'
    );
  }

  const maxInvoices = entitlement.features.maxInvoices;
  if (maxInvoices === -1) {
    return; // Unlimited plan
  }

  // Acquire row lock on Business so concurrent POST /invoices requests serialize atomically
  await tx.$executeRaw`SELECT id FROM businesses WHERE id = ${businessId} FOR UPDATE`;

  const currentCount = await tx.invoice.count({
    where: {
      businessId,
      status: { not: 'CANCELLED' },
    },
  });

  if (currentCount >= maxInvoices) {
    throw ApiError.forbidden(
      `Plan invoice limit (${maxInvoices}) reached on your "${entitlement.planCode}" plan. Upgrade your subscription to create more invoices.`
    );
  }
}

