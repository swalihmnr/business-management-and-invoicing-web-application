import './setup-env';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import mongoose from 'mongoose';

import { app } from '../src/app';
import {
  AuditLog,
  Customer,
  Device,
  DeviceChallenge,
  License,
  LicensingSettings,
  Plan,
  Subscription,
  Trial,
} from '../src/models';
import { verifyCustomerEmail } from '../src/services/auth.service';
import {
  buildDeviceChallengeMessage,
  consumeAndVerifyDeviceProof,
  deactivateDevice,
  normalizeEd25519PublicKey,
  registerOrUpdateDevice,
} from '../src/services/device.service';
import { activateTrial, getTrialStatus } from '../src/services/trial.service';
import { sha256Hex, signAccessToken } from '../src/utils/tokens';

function generateEd25519DeviceKeys() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const spkiBase64 = (publicKey.export({ format: 'der', type: 'spki' }) as Buffer).toString('base64');
  const spkiPem = publicKey.export({ format: 'pem', type: 'spki' }) as string;
  return { publicKey, privateKey, spkiBase64, spkiPem };
}

async function requestJson(
  server: http.Server,
  method: string,
  path: string,
  body?: unknown,
  headers?: Record<string, string>
) {
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Server address missing');
  const res = await fetch(`http://127.0.0.1:${addr.port}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
}

describe('Phase 3 — Email Verification', () => {
  it('verifies a valid verification token and activates accountStatus', async () => {
    const rawToken = 'valid_email_verification_token_123456';
    let saved = false;
    const customerDoc: any = {
      _id: new mongoose.Types.ObjectId(),
      name: 'Bob',
      email: 'bob@example.com',
      role: 'customer',
      emailVerified: false,
      accountStatus: 'pending_verification',
      emailVerificationTokenHash: sha256Hex(rawToken),
      emailVerificationExpiresAt: new Date(Date.now() + 3600_000),
      createdAt: new Date(),
      save: async () => {
        saved = true;
      },
    };

    const origFindOne = Customer.findOne;
    const origAuditCreate = AuditLog.create;
    (Customer as any).findOne = () => ({ select: async () => customerDoc });
    (AuditLog as any).create = async () => ({});

    try {
      const verified = await verifyCustomerEmail({ email: 'BOB@example.com', token: rawToken });
      assert.equal(saved, true);
      assert.equal(verified.emailVerified, true);
      assert.equal(verified.accountStatus, 'active');
    } finally {
      (Customer as any).findOne = origFindOne;
      (AuditLog as any).create = origAuditCreate;
    }
  });

  it('rejects wrong or expired verification tokens', async () => {
    const customerDoc: any = {
      _id: new mongoose.Types.ObjectId(),
      email: 'bob@example.com',
      emailVerified: false,
      accountStatus: 'pending_verification',
      emailVerificationTokenHash: sha256Hex('expected_token_value_1234567890'),
      emailVerificationExpiresAt: new Date(Date.now() - 1000), // expired
    };

    const origFindOne = Customer.findOne;
    (Customer as any).findOne = () => ({ select: async () => customerDoc });

    try {
      await assert.rejects(
        () => verifyCustomerEmail({ email: 'bob@example.com', token: 'wrong_token_value_1234567890123' }),
        (err: any) => err?.code === 'INVALID_VERIFICATION'
      );
      await assert.rejects(
        () => verifyCustomerEmail({ email: 'bob@example.com', token: 'expected_token_value_1234567890' }),
        (err: any) => err?.code === 'VERIFICATION_EXPIRED'
      );
    } finally {
      (Customer as any).findOne = origFindOne;
    }
  });
});

describe('Phase 3 — Ed25519 Device Key Validation & Challenge Proof', () => {
  it('accepts PEM and Base64 Ed25519 SPKI keys and rejects non-Ed25519 keys', () => {
    const { spkiBase64, spkiPem } = generateEd25519DeviceKeys();
    const fromBase64 = normalizeEd25519PublicKey(spkiBase64);
    const fromPem = normalizeEd25519PublicKey(spkiPem);
    assert.equal(fromBase64.normalizedBase64, fromPem.normalizedBase64);

    assert.throws(
      () => normalizeEd25519PublicKey('not-a-valid-key-base64'),
      (err: any) => err?.code === 'INVALID_DEVICE_KEY'
    );

    const { publicKey: rsaPub } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const rsaB64 = (rsaPub.export({ format: 'der', type: 'spki' }) as Buffer).toString('base64');
    assert.throws(
      () => normalizeEd25519PublicKey(rsaB64),
      (err: any) => err?.code === 'INVALID_DEVICE_KEY_ALGORITHM'
    );
  });

  it('verifies valid Ed25519 challenge signature and rejects wrong key / replay', async () => {
    const { spkiBase64, privateKey } = generateEd25519DeviceKeys();
    const { privateKey: wrongPrivKey } = generateEd25519DeviceKeys();
    const customerId = new mongoose.Types.ObjectId().toString();
    const deviceId = 'dev-uuid-12345678';
    const challengeId = crypto.randomUUID();
    const nonce = 'nonce_abcdef123456';

    const message = buildDeviceChallengeMessage({
      challengeId,
      deviceId,
      nonce,
      purpose: 'trial',
    });
    const validSig = crypto.sign(null, Buffer.from(message, 'utf8'), privateKey).toString('base64');
    const wrongSig = crypto.sign(null, Buffer.from(message, 'utf8'), wrongPrivKey).toString('base64');

    const origFindAndUpdate = DeviceChallenge.findOneAndUpdate;
    let claimedOnce = false;
    (DeviceChallenge as any).findOneAndUpdate = async () => {
      if (claimedOnce) return null;
      claimedOnce = true;
      return {
        challengeId,
        customerId: new mongoose.Types.ObjectId(customerId),
        deviceId,
        nonce,
        purpose: 'trial',
      };
    };

    try {
      const ok = await consumeAndVerifyDeviceProof({
        customerId,
        deviceId,
        devicePublicKey: spkiBase64,
        challengeId,
        signatureBase64: validSig,
        expectedPurpose: 'trial',
      });
      assert.equal(ok.normalizedPublicKey, spkiBase64);

      // Replay must be rejected because challenge was atomically claimed
      await assert.rejects(
        () =>
          consumeAndVerifyDeviceProof({
            customerId,
            deviceId,
            devicePublicKey: spkiBase64,
            challengeId,
            signatureBase64: validSig,
            expectedPurpose: 'trial',
          }),
        (err: any) => err?.code === 'INVALID_DEVICE_CHALLENGE'
      );

      // Reset mock to test wrong private key signature
      claimedOnce = false;
      await assert.rejects(
        () =>
          consumeAndVerifyDeviceProof({
            customerId,
            deviceId,
            devicePublicKey: spkiBase64,
            challengeId,
            signatureBase64: wrongSig,
            expectedPurpose: 'trial',
          }),
        (err: any) => err?.code === 'INVALID_DEVICE_PROOF'
      );
    } finally {
      (DeviceChallenge as any).findOneAndUpdate = origFindAndUpdate;
    }
  });

  it('enforces device activation limits and revokes licenses on deactivation', async () => {
    const { spkiBase64, privateKey } = generateEd25519DeviceKeys();
    const customerId = new mongoose.Types.ObjectId().toString();
    const deviceId = 'dev-limit-test-001';
    const challengeId = crypto.randomUUID();
    const message = buildDeviceChallengeMessage({
      challengeId,
      deviceId,
      nonce: 'n1',
      purpose: 'register',
    });
    const sig = crypto.sign(null, Buffer.from(message, 'utf8'), privateKey).toString('base64');

    const origChallenge = DeviceChallenge.findOneAndUpdate;
    const origDeviceFindOne = Device.findOne;
    const origDeviceCount = Device.countDocuments;
    const origSubFindOne = Subscription.findOne;
    const origSettingsFindOne = LicensingSettings.findOne;
    const origLicenseUpdateMany = License.updateMany;
    const origAuditCreate = AuditLog.create;

    (DeviceChallenge as any).findOneAndUpdate = async () => ({
      challengeId,
      deviceId,
      nonce: 'n1',
      purpose: 'register',
    });
    (Device as any).findOne = () => ({ session: async () => null });
    (Device as any).countDocuments = () => ({ session: async () => 2 });
    (Subscription as any).findOne = () => ({ sort: () => ({ exec: async () => null }) });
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

    try {
      await assert.rejects(
        () =>
          registerOrUpdateDevice({
            customerId,
            deviceId,
            devicePublicKey: spkiBase64,
            installationId: 'install-xyz-001',
            platform: 'darwin',
            architecture: 'arm64',
            applicationVersion: '1.0.0',
            challengeId,
            signatureBase64: sig,
          }),
        (err: any) => err?.code === 'DEVICE_LIMIT_REACHED'
      );

      // Test deactivation revokes bound active licenses
      const fakeDevice = {
        _id: new mongoose.Types.ObjectId(),
        deviceId,
        devicePublicKey: spkiBase64,
        status: 'active',
        save: async () => {},
      };
      (Device as any).findOne = async () => fakeDevice;
      (License as any).updateMany = async () => ({ modifiedCount: 2 });
      (AuditLog as any).create = async () => ({});

      const deact = await deactivateDevice({ customerId, deviceId });
      assert.equal(deact.status, 'deactivated');
      assert.equal(deact.revokedLicenses, 2);
    } finally {
      (DeviceChallenge as any).findOneAndUpdate = origChallenge;
      (Device as any).findOne = origDeviceFindOne;
      (Device as any).countDocuments = origDeviceCount;
      (Subscription as any).findOne = origSubFindOne;
      (LicensingSettings as any).findOne = origSettingsFindOne;
      (License as any).updateMany = origLicenseUpdateMany;
      (AuditLog as any).create = origAuditCreate;
    }
  });
});

describe('Phase 3 — Trial Eligibility, Abuse Guards & HTTP Routes', () => {
  let server: http.Server;

  beforeEach(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  });

  it('blocks /api/licensing/trial/activate if email is unverified', async () => {
    const fakeId = new mongoose.Types.ObjectId().toString();
    const token = signAccessToken({ sub: fakeId, email: 'unverified@example.com', role: 'customer' });
    const { spkiBase64 } = generateEd25519DeviceKeys();

    const origFindById = Customer.findById;
    (Customer as any).findById = () => ({
      select: async () => ({
        _id: fakeId,
        name: 'New User',
        email: 'unverified@example.com',
        role: 'customer',
        accountStatus: 'pending_verification',
        emailVerified: false,
      }),
    });

    try {
      const res = await requestJson(
        server,
        'POST',
        '/api/licensing/trial/activate',
        {
          deviceId: 'dev-unverified-001',
          devicePublicKey: spkiBase64,
          installationId: 'inst-unverified-001',
          platform: 'win32',
          architecture: 'x64',
          applicationVersion: '1.0.0',
          challengeId: crypto.randomUUID(),
          signatureBase64: 'A'.repeat(88),
        },
        { Authorization: `Bearer ${token}` }
      );
      assert.equal(res.status, 403);
      assert.equal(res.body.code, 'EMAIL_NOT_VERIFIED');
    } finally {
      (Customer as any).findById = origFindById;
    }
  });

  it('prevents repeat trials and installation reinstall abuse', async () => {
    const { spkiBase64, privateKey } = generateEd25519DeviceKeys();
    const customerId = new mongoose.Types.ObjectId().toString();
    const deviceId = 'dev-trial-abuse-001';
    const challengeId = crypto.randomUUID();
    const message = buildDeviceChallengeMessage({
      challengeId,
      deviceId,
      nonce: 'n2',
      purpose: 'trial',
    });
    const sig = crypto.sign(null, Buffer.from(message, 'utf8'), privateKey).toString('base64');

    const origCustomerFindById = Customer.findById;
    const origTrialFindOne = Trial.findOne;
    const origTrialCount = Trial.countDocuments;
    const origSettingsFindOne = LicensingSettings.findOne;
    const origAuditCreate = AuditLog.create;

    (Customer as any).findById = async () => ({
      _id: customerId,
      emailVerified: true,
      accountStatus: 'active',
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
    (AuditLog as any).create = async () => ({});

    try {
      // 1. Account already used a trial
      (Trial as any).findOne = async () => ({ status: 'expired' });
      await assert.rejects(
        () =>
          activateTrial({
            customerId,
            deviceId,
            devicePublicKey: spkiBase64,
            installationId: 'install-reused-001',
            platform: 'linux',
            architecture: 'x64',
            applicationVersion: '1.0.0',
            challengeId,
            signatureBase64: sig,
          }),
        (err: any) => err?.code === 'TRIAL_ALREADY_USED'
      );

      // 2. Different account on same installation ID exceeds maxTrialsPerInstallation
      (Trial as any).findOne = async () => null;
      (Trial as any).countDocuments = async () => 1;
      await assert.rejects(
        () =>
          activateTrial({
            customerId,
            deviceId,
            devicePublicKey: spkiBase64,
            installationId: 'install-reused-001',
            platform: 'linux',
            architecture: 'x64',
            applicationVersion: '1.0.0',
            challengeId,
            signatureBase64: sig,
          }),
        (err: any) => err?.code === 'TRIAL_INELIGIBLE'
      );
    } finally {
      (Customer as any).findById = origCustomerFindById;
      (Trial as any).findOne = origTrialFindOne;
      (Trial as any).countDocuments = origTrialCount;
      (LicensingSettings as any).findOne = origSettingsFindOne;
      (AuditLog as any).create = origAuditCreate;
    }
  });

  it('activates a 7-day trial inside transaction and handles server-side expiry check', async () => {
    const { spkiBase64, privateKey } = generateEd25519DeviceKeys();
    const customerId = new mongoose.Types.ObjectId().toString();
    const deviceId = 'dev-trial-ok-001';
    const challengeId = crypto.randomUUID();
    const message = buildDeviceChallengeMessage({
      challengeId,
      deviceId,
      nonce: 'n3',
      purpose: 'trial',
    });
    const sig = crypto.sign(null, Buffer.from(message, 'utf8'), privateKey).toString('base64');

    const origCustomerFindById = Customer.findById;
    const origTrialFindOne = Trial.findOne;
    const origTrialCount = Trial.countDocuments;
    const origTrialCreate = Trial.create;
    const origDeviceFindOne = Device.findOne;
    const origDeviceCount = Device.countDocuments;
    const origDeviceCreate = Device.create;
    const origPlanFindOne = Plan.findOne;
    const origPlanFindById = Plan.findById;
    const origSubFindOne = Subscription.findOne;
    const origSubCreate = Subscription.create;
    const origSubUpdateMany = Subscription.updateMany;
    const origLicUpdateMany = License.updateMany;
    const origLicCreate = License.create;
    const origSettingsFindOne = LicensingSettings.findOne;
    const origChallenge = DeviceChallenge.findOneAndUpdate;
    const origAuditCreate = AuditLog.create;
    const origStartSession = mongoose.startSession;

    (mongoose as any).startSession = async () => ({
      withTransaction: async (fn: () => Promise<void>) => fn(),
      endSession: async () => {},
    });
    (Customer as any).findById = async () => ({
      _id: customerId,
      emailVerified: true,
      accountStatus: 'active',
    });
    (Trial as any).findOne = async () => null;
    (Trial as any).countDocuments = async () => 0;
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
    (Plan as any).findOne = async () => ({
      _id: new mongoose.Types.ObjectId(),
      code: 'trial',
      name: 'Free Trial',
      features: { maxInvoices: 50, advancedReports: true, customTemplates: true, multipleUsers: false, maxDevices: 1 },
    });
    (Plan as any).findById = () => ({ lean: () => ({ exec: async () => null }) });
    (Subscription as any).findOne = () => ({ sort: () => ({ exec: async () => null }) });
    (DeviceChallenge as any).findOneAndUpdate = async () => ({
      challengeId,
      deviceId,
      nonce: 'n3',
      purpose: 'trial',
    });

    const devChain = {
      session: async () => null,
      then: (resolve: (v: null) => unknown) => resolve(null),
    };
    (Device as any).findOne = () => devChain;
    (Device as any).countDocuments = () => ({ session: async () => 0 });
    const createdDevId = new mongoose.Types.ObjectId();
    (Device as any).create = async (docs: any[]) => [
      { ...docs[0], _id: createdDevId, activatedAt: new Date() },
    ];
    (Trial as any).create = async (docs: any[]) => [
      { ...docs[0], _id: new mongoose.Types.ObjectId() },
    ];
    (Subscription as any).create = async (docs: any[]) => [
      { ...docs[0], _id: new mongoose.Types.ObjectId() },
    ];
    (License as any).updateMany = async () => ({ modifiedCount: 0 });
    (License as any).create = async (docs: any[]) => [
      { ...docs[0], _id: new mongoose.Types.ObjectId() },
    ];
    (AuditLog as any).create = async () => [{}];

    try {
      const activated = await activateTrial({
        customerId,
        deviceId,
        devicePublicKey: spkiBase64,
        installationId: 'install-fresh-001',
        platform: 'linux',
        architecture: 'x64',
        applicationVersion: '1.0.0',
        challengeId,
        signatureBase64: sig,
      });

      assert.equal(activated.trial.durationDays, 7);
      const diffDays =
        (new Date(activated.trial.expiresAt).getTime() -
          new Date(activated.trial.startedAt).getTime()) /
        (24 * 60 * 60 * 1000);
      assert.equal(Math.round(diffDays), 7);
      assert.equal(activated.subscription.status, 'trialing');

      // Test server-side expiry check transitions active -> expired once past expiresAt
      let trialSavedStatus = 'active';
      (Trial as any).findOne = async () => ({
        _id: new mongoose.Types.ObjectId(),
        status: 'active',
        startedAt: new Date(Date.now() - 8 * 86_400_000),
        expiresAt: new Date(Date.now() - 1000),
        durationDays: 7,
        save: async function () {
          trialSavedStatus = this.status;
        },
      });
      (Subscription as any).updateMany = async () => ({ modifiedCount: 1 });

      const status = await getTrialStatus(customerId);
      assert.equal(status.isExpired, true);
      assert.equal(status.status, 'expired');
      assert.equal(trialSavedStatus, 'expired');
    } finally {
      (mongoose as any).startSession = origStartSession;
      (Customer as any).findById = origCustomerFindById;
      (Trial as any).findOne = origTrialFindOne;
      (Trial as any).countDocuments = origTrialCount;
      (Trial as any).create = origTrialCreate;
      (Device as any).findOne = origDeviceFindOne;
      (Device as any).countDocuments = origDeviceCount;
      (Device as any).create = origDeviceCreate;
      (Plan as any).findOne = origPlanFindOne;
      (Plan as any).findById = origPlanFindById;
      (Subscription as any).findOne = origSubFindOne;
      (Subscription as any).create = origSubCreate;
      (Subscription as any).updateMany = origSubUpdateMany;
      (License as any).updateMany = origLicUpdateMany;
      (License as any).create = origLicCreate;
      (LicensingSettings as any).findOne = origSettingsFindOne;
      (DeviceChallenge as any).findOneAndUpdate = origChallenge;
      (AuditLog as any).create = origAuditCreate;
    }
  });
});
