import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { createPlatformManager } from '../src/platform/platform-manager';
import { SafeStorageBackend } from '../src/platform/secure-storage.types';
import { DesktopLicenseManager } from '../src/licensing/license-manager';
import { canonicalSerialize, LICENSE_DOMAIN_PREFIX } from '../src/licensing/canonical-json';

function makeMockBackend(): SafeStorageBackend {
  const key = crypto.randomBytes(32);
  return {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: (plainText: string) => {
      const iv = crypto.randomBytes(16);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const enc = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), enc]);
    },
    decryptString: (encrypted: Buffer) => {
      const iv = encrypted.subarray(0, 16);
      const tag = encrypted.subarray(16, 32);
      const enc = encrypted.subarray(32);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
    },
  };
}

const dirs: string[] = [];
function tmpDir(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bizinvoice-p11-'));
  dirs.push(d);
  return d;
}

afterEach(() => {
  while (dirs.length > 0) {
    fs.rmSync(dirs.pop()!, { recursive: true, force: true });
  }
});

describe('Phase 11 — Application Update Preservation & Post-Expiry Data Safety', () => {
  it('preserves device identity, vault secrets, and cached license across normal app updates (1.0.0 -> 1.1.0)', async () => {
    const tmp = tmpDir();
    const backend = makeMockBackend();
    const serverKeys = crypto.generateKeyPairSync('ed25519');
    const pubPem = serverKeys.publicKey.export({ format: 'pem', type: 'spki' }) as string;

    const server = http.createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const body = chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
      const send = (status: number, data: unknown) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, message: 'ok', data }));
      };

      if (req.url === '/api/auth/login') {
        return send(200, {
          customer: { id: 'c-upd', name: 'Upd', email: 'u@test.com', emailVerified: true, accountStatus: 'active', role: 'customer' },
          accessToken: 'acc-upd',
          refreshToken: 'ref-upd',
        });
      }
      if (req.url === '/api/licensing/keys') {
        return send(200, { activeKeyId: 'ed25519-v1', publicKeys: { 'ed25519-v1': pubPem } });
      }
      if (req.url === '/api/licensing/device/challenge') {
        return send(200, { challengeId: crypto.randomUUID(), nonce: 'n', purpose: body.purpose, expiresAt: new Date(Date.now() + 60_000).toISOString() });
      }
      if (req.url === '/api/licensing/trial/activate') {
        const now = Date.now();
        const payload = {
          licenseId: 'lic_upd_1',
          customerId: 'c-upd',
          deviceId: body.deviceId,
          plan: { code: 'trial', name: 'Free Trial', version: 1 },
          issuedAt: new Date(now).toISOString(),
          expiresAt: new Date(now + 7 * 86_400_000).toISOString(),
          offlineUntil: new Date(now + 7 * 86_400_000).toISOString(),
          features: { maxInvoices: 50, advancedReports: true, customTemplates: true, multipleUsers: false, maxDevices: 1 },
          licenseVersion: 1,
          keyId: 'ed25519-v1',
        };
        const sig = crypto.sign(null, Buffer.from(LICENSE_DOMAIN_PREFIX + canonicalSerialize(payload), 'utf8'), serverKeys.privateKey).toString('base64');
        return send(201, {
          trial: { id: 't1', status: 'active', startedAt: payload.issuedAt, expiresAt: payload.expiresAt, durationDays: 7 },
          subscription: { id: 's1', status: 'trialing', paidThroughAt: payload.expiresAt },
          signedLicense: { format: 'BIZINVOICE_LICENSE_V1', payload, signature: sig },
          serverTime: payload.issuedAt,
        });
      }
      res.writeHead(404);
      res.end('{}');
    });

    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as any).port;

    try {
      const pmV1 = createPlatformManager({ platform: 'linux', arch: 'x64', userDataDir: tmp, getSafeStorageBackend: () => backend });
      const mgrV1 = new DesktopLicenseManager(pmV1, '1.0.0', `http://127.0.0.1:${port}/api`);
      await mgrV1.initialize();
      await mgrV1.loginAccount({ email: 'u@test.com', password: 'Password123!' });
      const v1Status = await mgrV1.activateTrial();
      assert.equal(v1Status.licenseStatus, 'active');

      // Simulate app update to 1.1.0 with same userDataDir & OS keyring
      const pmV2 = createPlatformManager({ platform: 'linux', arch: 'x64', userDataDir: tmp, getSafeStorageBackend: () => backend });
      const mgrV2 = new DesktopLicenseManager(pmV2, '1.1.0', `http://127.0.0.1:${port}/api`);
      const v2Status = await mgrV2.initialize();
      assert.equal(v2Status.licenseStatus, 'active');
      assert.equal(v2Status.device?.deviceId, v1Status.device?.deviceId);
      assert.equal(v2Status.authenticated, true);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  it('clears previous customer cached Basic license when switching accounts and recovers Pro plan from server', async () => {
    const tmp = tmpDir();
    const backend = makeMockBackend();
    const serverKeys = crypto.generateKeyPairSync('ed25519');
    const pubPem = serverKeys.publicKey.export({ format: 'pem', type: 'spki' }) as string;

    const signPayload = (payload: any) => {
      const signature = crypto
        .sign(null, Buffer.from(LICENSE_DOMAIN_PREFIX + canonicalSerialize(payload), 'utf8'), serverKeys.privateKey)
        .toString('base64');
      return { format: 'BIZINVOICE_LICENSE_V1', payload, signature };
    };

    let activeCustomer = { id: 'cust-old-basic', name: 'Old', email: 'old@test.com', role: 'customer', emailVerified: true, accountStatus: 'active' };

    const server = http.createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const body = chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
      const send = (status: number, data: unknown) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, message: 'ok', data }));
      };

      if (req.url === '/api/auth/login') {
        activeCustomer =
          body.email === 'pro@test.com'
            ? { id: 'cust-new-pro', name: 'Pro User', email: 'pro@test.com', role: 'customer', emailVerified: true, accountStatus: 'active' }
            : { id: 'cust-old-basic', name: 'Old', email: 'old@test.com', role: 'customer', emailVerified: true, accountStatus: 'active' };
        return send(200, {
          customer: activeCustomer,
          accessToken: `acc-${activeCustomer.id}`,
          refreshToken: `ref-${activeCustomer.id}`,
        });
      }
      if (req.url === '/api/licensing/keys') {
        return send(200, { activeKeyId: 'ed25519-v1', publicKeys: { 'ed25519-v1': pubPem } });
      }
      if (req.url === '/api/licensing/device/challenge') {
        return send(200, { challengeId: crypto.randomUUID(), nonce: 'n', purpose: body.purpose, expiresAt: new Date(Date.now() + 60_000).toISOString() });
      }
      if (req.url === '/api/licensing/trial/activate') {
        const now = Date.now();
        const payload = {
          licenseId: 'lic_old_basic',
          customerId: 'cust-old-basic',
          deviceId: body.deviceId,
          plan: { code: 'basic', name: 'Basic', version: 1 },
          issuedAt: new Date(now).toISOString(),
          expiresAt: new Date(now + 30 * 86_400_000).toISOString(),
          offlineUntil: new Date(now + 7 * 86_400_000).toISOString(),
          features: { maxInvoices: 100, advancedReports: false, customTemplates: false, multipleUsers: false, maxDevices: 1 },
          licenseVersion: 1,
          keyId: 'ed25519-v1',
        };
        return send(201, {
          trial: { id: 't1', status: 'active', startedAt: payload.issuedAt, expiresAt: payload.expiresAt, durationDays: 7 },
          subscription: { id: 's1', status: 'active', paidThroughAt: payload.expiresAt },
          signedLicense: signPayload(payload),
          serverTime: payload.issuedAt,
        });
      }
      if (req.url === '/api/licensing/validate') {
        // Assert desktop does NOT send stale old customer's licenseId after switching customer
        assert.notEqual(body.licenseId, 'lic_old_basic');
        return send(200, {
          valid: true,
          licenseStatus: 'active',
          subscriptionStatus: 'active',
          deviceStatus: 'active',
          plan: { code: 'pro', name: 'Pro' },
          paidThroughAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
          serverTime: new Date().toISOString(),
        });
      }
      if (req.url === '/api/licensing/refresh') {
        const now = Date.now();
        const payload = {
          licenseId: 'lic_new_pro',
          customerId: 'cust-new-pro',
          deviceId: body.deviceId,
          plan: { code: 'pro', name: 'Pro', version: 1 },
          issuedAt: new Date(now).toISOString(),
          expiresAt: new Date(now + 30 * 86_400_000).toISOString(),
          offlineUntil: new Date(now + 7 * 86_400_000).toISOString(),
          features: { maxInvoices: 1000, advancedReports: true, customTemplates: true, multipleUsers: false, maxDevices: 2 },
          licenseVersion: 1,
          keyId: 'ed25519-v1',
        };
        return send(200, {
          valid: true,
          signedLicense: signPayload(payload),
          subscriptionStatus: 'active',
          deviceStatus: 'active',
          serverTime: payload.issuedAt,
        });
      }
      res.writeHead(404);
      res.end('{}');
    });

    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as any).port;

    try {
      const pm = createPlatformManager({ platform: 'linux', arch: 'x64', userDataDir: tmp, getSafeStorageBackend: () => backend });
      const mgr = new DesktopLicenseManager(pm, '1.0.0', `http://127.0.0.1:${port}/api`);
      await mgr.initialize();
      await mgr.loginAccount({ email: 'old@test.com', password: 'Password123!' });
      const oldStatus = await mgr.activateTrial();
      assert.equal(oldStatus.plan?.code, 'basic');

      // Switch to new customer with approved Pro plan — stale Basic cache must be cleared & replaced by Pro
      await mgr.loginAccount({ email: 'pro@test.com', password: 'Password123!' });
      const newStatus = await mgr.getStatus();
      assert.equal(newStatus.licenseStatus, 'active');
      assert.equal(newStatus.plan?.code, 'pro');
      assert.equal(newStatus.plan?.name, 'Pro');
      assert.equal(newStatus.entitlements.features.advancedReports, true);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});

