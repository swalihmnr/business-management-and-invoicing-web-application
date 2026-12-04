import './setup-env';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import mongoose from 'mongoose';

import { app } from '../src/app';
import {
  resetSigningKeysCache,
  setSigningKeysForTesting,
} from '../src/config/keys';
import {
  AuditLog,
  Customer,
  Device,
  DeviceChallenge,
  License,
  LicensingSettings,
  Plan,
  Subscription,
} from '../src/models';
import { buildDeviceChallengeMessage } from '../src/services/device.service';
import {
  computeOfflineUntil,
  CURRENT_LICENSE_VERSION,
  signLicensePayload,
  SignedLicensePayload,
} from '../src/services/licenseSigning.service';
import {
  refreshSignedLicense,
  validateLicenseOnline,
} from '../src/services/licenseValidation.service';
import { canonicalSerialize } from '../src/utils/canonicalJson';
import { verifySignedLicense } from '../../desktop/src/licensing/license-verifier';
import { canonicalSerialize as desktopCanonicalSerialize } from '../../desktop/src/licensing/canonical-json';

function makeKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pubPem = publicKey.export({ format: 'pem', type: 'spki' }) as string;
  return { publicKey, privateKey, pubPem };
}

function makePayload(overrides: Partial<SignedLicensePayload> = {}): SignedLicensePayload {
  const now = Date.now();
  return {
    licenseId: `lic_${crypto.randomUUID()}`,
    customerId: '507f1f77bcf86cd799439011',
    deviceId: 'dev-alpha-001',
    plan: { code: 'pro', name: 'Pro', version: 1 },
    issuedAt: new Date(now - 60_000).toISOString(),
    expiresAt: new Date(now + 30 * 86_400_000).toISOString(),
    offlineUntil: new Date(now + 7 * 86_400_000).toISOString(),
    features: {
      maxInvoices: 1000,
      advancedReports: true,
      customTemplates: true,
      multipleUsers: false,
      maxDevices: 2,
    },
    licenseVersion: CURRENT_LICENSE_VERSION,
    keyId: 'ed25519-v1',
    ...overrides,
  };
}

describe('Phase 4 — Canonical Serialization & Desktop Ed25519 Verification', () => {
  afterEach(() => {
    resetSigningKeysCache();
  });

  it('produces identical canonical JSON regardless of object key insertion order', () => {
    const a = { z: 1, a: { d: true, c: 'x' }, m: [2, 1] };
    const b = { m: [2, 1], a: { c: 'x', d: true }, z: 1 };
    assert.equal(canonicalSerialize(a), canonicalSerialize(b));
    assert.equal(canonicalSerialize(a), desktopCanonicalSerialize(b));
  });

  it('caps offlineUntil by actual subscription expiresAt', () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const shortExpiry = new Date('2026-12-03T00:00:00Z');
    const longExpiry = new Date('2027-01-01T00:00:00Z');

    assert.equal(
      computeOfflineUntil(now, shortExpiry, 7).toISOString(),
      shortExpiry.toISOString()
    );
    assert.equal(
      computeOfflineUntil(now, longExpiry, 7).toISOString(),
      new Date('2026-12-08T00:00:00Z').toISOString()
    );
  });

  it('verifies valid signature and rejects tampered, unsigned, wrong-device, expired, or unsupported licenses', () => {
    const k1 = makeKeyPair();
    setSigningKeysForTesting({
      activeKeyId: 'ed25519-v1',
      privateKey: k1.privateKey,
      publicKeysPem: { 'ed25519-v1': k1.pubPem },
    });

    const payload = makePayload({ keyId: 'ed25519-v1' });
    const signed = signLicensePayload(payload);
    const keyRing = { 'ed25519-v1': k1.pubPem };

    const ok = verifySignedLicense(signed, {
      expectedDeviceId: 'dev-alpha-001',
      publicKeysOverride: keyRing,
    });
    assert.equal(ok.valid, true);
    assert.equal(ok.payload?.plan.code, 'pro');

    // Tampered feature limit
    const tampered = structuredClone(signed);
    tampered.payload.features.maxInvoices = 999_999;
    assert.equal(
      verifySignedLicense(tampered, { expectedDeviceId: 'dev-alpha-001', publicKeysOverride: keyRing }).reason,
      'INVALID_SIGNATURE'
    );

    // Unsigned plain JSON
    assert.equal(
      verifySignedLicense({ payload }, { expectedDeviceId: 'dev-alpha-001', publicKeysOverride: keyRing }).reason,
      'UNSIGNED_OR_MALFORMED'
    );

    // Device mismatch
    assert.equal(
      verifySignedLicense(signed, { expectedDeviceId: 'dev-other-999', publicKeysOverride: keyRing }).reason,
      'DEVICE_MISMATCH'
    );

    // Unsupported version
    const futurePayload = makePayload({ licenseVersion: 99 });
    const signedFuture = signLicensePayload(futurePayload);
    assert.equal(
      verifySignedLicense(signedFuture, { expectedDeviceId: 'dev-alpha-001', publicKeysOverride: keyRing }).reason,
      'UNSUPPORTED_LICENSE_VERSION'
    );

    // Expired license
    const expiredPayload = makePayload({
      issuedAt: new Date(Date.now() - 10 * 86_400_000).toISOString(),
      expiresAt: new Date(Date.now() - 1000).toISOString(),
      offlineUntil: new Date(Date.now() - 1000).toISOString(),
    });
    const signedExpired = signLicensePayload(expiredPayload);
    assert.equal(
      verifySignedLicense(signedExpired, { expectedDeviceId: 'dev-alpha-001', publicKeysOverride: keyRing }).reason,
      'LICENSE_EXPIRED'
    );

    // Offline lease expired while subscription still active
    const offlineExpiredPayload = makePayload({
      issuedAt: new Date(Date.now() - 8 * 86_400_000).toISOString(),
      offlineUntil: new Date(Date.now() - 60_000).toISOString(),
      expiresAt: new Date(Date.now() + 20 * 86_400_000).toISOString(),
    });
    const signedOfflineExpired = signLicensePayload(offlineExpiredPayload);
    assert.equal(
      verifySignedLicense(signedOfflineExpired, {
        expectedDeviceId: 'dev-alpha-001',
        publicKeysOverride: keyRing,
      }).reason,
      'OFFLINE_LEASE_EXPIRED'
    );
  });

  it('supports key rotation with multiple simultaneous public keys and rejects unknown keyIds', () => {
    const k1 = makeKeyPair();
    const k2 = makeKeyPair();

    // Sign old license with v1
    setSigningKeysForTesting({
      activeKeyId: 'ed25519-v1',
      privateKey: k1.privateKey,
      publicKeysPem: { 'ed25519-v1': k1.pubPem },
    });
    const licV1 = signLicensePayload(makePayload({ keyId: 'ed25519-v1' }));

    // Rotate server to v2 while retaining both public keys on desktop
    setSigningKeysForTesting({
      activeKeyId: 'ed25519-v2',
      privateKey: k2.privateKey,
      publicKeysPem: { 'ed25519-v1': k1.pubPem, 'ed25519-v2': k2.pubPem },
    });
    const licV2 = signLicensePayload(makePayload({ keyId: 'ed25519-v2' }));

    const rotatedRing = { 'ed25519-v1': k1.pubPem, 'ed25519-v2': k2.pubPem };
    assert.equal(
      verifySignedLicense(licV1, { expectedDeviceId: 'dev-alpha-001', publicKeysOverride: rotatedRing }).valid,
      true
    );
    assert.equal(
      verifySignedLicense(licV2, { expectedDeviceId: 'dev-alpha-001', publicKeysOverride: rotatedRing }).valid,
      true
    );

    // Only having v1 rejects v2 with UNKNOWN_KEY_ID
    assert.equal(
      verifySignedLicense(licV2, {
        expectedDeviceId: 'dev-alpha-001',
        publicKeysOverride: { 'ed25519-v1': k1.pubPem },
      }).reason,
      'UNKNOWN_KEY_ID'
    );
  });
});

describe('Phase 4 — Validation, Revocation, Refresh & Public Keys Endpoint', () => {
  let server: http.Server;

  beforeEach(async () => {
    const k = makeKeyPair();
    setSigningKeysForTesting({
      activeKeyId: 'ed25519-v1',
      privateKey: k.privateKey,
      publicKeysPem: { 'ed25519-v1': k.pubPem },
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
  });

  afterEach(async () => {
    resetSigningKeysCache();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  });

  it('serves active public verification keys without private key material at GET /api/licensing/keys', async () => {
    const addr = server.address() as any;
    const res = await fetch(`http://127.0.0.1:${addr.port}/api/licensing/keys`);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.data.activeKeyId, 'ed25519-v1');
    assert.ok(body.data.publicKeys['ed25519-v1'].includes('BEGIN PUBLIC KEY'));
    assert.equal(JSON.stringify(body).includes('PRIVATE KEY'), false);
  });

  it('detects revoked licenses during online validation and issues refreshed licenses on refresh', async () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const spkiBase64 = (publicKey.export({ format: 'der', type: 'spki' }) as Buffer).toString('base64');
    const customerId = new mongoose.Types.ObjectId().toString();
    const deviceObjectId = new mongoose.Types.ObjectId();
    const deviceId = 'dev-refresh-001';
    const challengeId = crypto.randomUUID();
    const msg = buildDeviceChallengeMessage({ challengeId, deviceId, nonce: 'rn1', purpose: 'refresh' });
    const sig = crypto.sign(null, Buffer.from(msg, 'utf8'), privateKey).toString('base64');

    const origCustomer = Customer.findById;
    const origDevice = Device.findOne;
    const origChallenge = DeviceChallenge.findOneAndUpdate;
    const origLicFindOne = License.findOne;
    const origLicUpdateMany = License.updateMany;
    const origLicCreate = License.create;
    const origSubFindOne = Subscription.findOne;
    const origPlanFindById = Plan.findById;
    const origSettings = LicensingSettings.findOne;
    const origAudit = AuditLog.create;

    (Customer as any).findById = async () => ({ _id: customerId, accountStatus: 'active' });
    (Device as any).findOne = async () => ({
      _id: deviceObjectId,
      deviceId,
      devicePublicKey: spkiBase64,
      status: 'active',
      save: async () => {},
    });
    (DeviceChallenge as any).findOneAndUpdate = async () => ({
      challengeId,
      deviceId,
      nonce: 'rn1',
      purpose: 'refresh',
    });
    (License as any).findOne = async () => ({
      licenseId: 'lic_revoked_1',
      revocationStatus: 'revoked',
      revocationReason: 'Chargeback fraud',
    });

    try {
      const revokedRes = await validateLicenseOnline({
        customerId,
        deviceId,
        challengeId,
        signatureBase64: sig,
        licenseId: 'lic_revoked_1',
      });
      assert.equal(revokedRes.valid, false);
      assert.equal(revokedRes.licenseStatus, 'revoked');

      // Test license refresh issues a new cryptographically verifiable envelope
      (Subscription as any).findOne = () => ({
        sort: () => ({
          exec: async () => ({
            _id: new mongoose.Types.ObjectId(),
            planId: new mongoose.Types.ObjectId(),
            status: 'active',
            paidThroughAt: new Date(Date.now() + 25 * 86_400_000),
          }),
        }),
      });
      (Plan as any).findById = async () => ({
        _id: new mongoose.Types.ObjectId(),
        code: 'pro',
        name: 'Pro',
        version: 1,
        features: {
          maxInvoices: 1000,
          advancedReports: true,
          customTemplates: true,
          multipleUsers: false,
          maxDevices: 2,
        },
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
      (License as any).updateMany = async () => ({ modifiedCount: 1 });
      (License as any).create = async (docs: any[]) => docs;
      (AuditLog as any).create = async () => ({});

      const refreshed = await refreshSignedLicense({
        customerId,
        deviceId,
        challengeId,
        signatureBase64: sig,
      });
      assert.equal(refreshed.valid, true);
      assert.ok(refreshed.signedLicense);
      assert.equal(refreshed.signedLicense!.payload.plan.code, 'pro');
    } finally {
      (Customer as any).findById = origCustomer;
      (Device as any).findOne = origDevice;
      (DeviceChallenge as any).findOneAndUpdate = origChallenge;
      (License as any).findOne = origLicFindOne;
      (License as any).updateMany = origLicUpdateMany;
      (License as any).create = origLicCreate;
      (Subscription as any).findOne = origSubFindOne;
      (Plan as any).findById = origPlanFindById;
      (LicensingSettings as any).findOne = origSettings;
      (AuditLog as any).create = origAudit;
    }
  });
});

