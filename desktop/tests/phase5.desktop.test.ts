import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import {
  createPlatformManager,
  createSecureStorageForPlatform,
} from '../src/platform/platform-manager';
import {
  SafeStorageBackend,
  SecureStorageUnavailableError,
} from '../src/platform/secure-storage.types';
import { DeviceIdentityManager } from '../src/licensing/device-identity';
import { DesktopLicenseManager } from '../src/licensing/license-manager';
import { canonicalSerialize, LICENSE_DOMAIN_PREFIX } from '../src/licensing/canonical-json';

function makeMockSafeStorageBackend(options?: {
  available?: boolean;
  backendName?: string;
}): SafeStorageBackend {
  const key = crypto.randomBytes(32);
  return {
    isEncryptionAvailable: () => options?.available ?? true,
    getSelectedStorageBackend: () => options?.backendName ?? 'gnome_libsecret',
    encryptString: (plainText: string) => {
      const iv = crypto.randomBytes(16);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const enc = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
      const tag = cipher.getAuthTag();
      return Buffer.concat([iv, tag, enc]);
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

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bizinvoice-p5-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Phase 5 — Cross-Platform OS Secure Storage Adapters', () => {
  it('supports Windows DPAPI, Linux Secret Service, and macOS Keychain encrypted roundtrips', async () => {
    for (const platform of ['win32', 'linux', 'darwin'] as const) {
      const tmp = makeTempDir();
      const backend = makeMockSafeStorageBackend({
        available: true,
        backendName: platform === 'linux' ? 'gnome_libsecret' : platform,
      });
      const adapter = createSecureStorageForPlatform(platform, path.join(tmp, 'vault'), () => backend);

      assert.equal(adapter.isAvailable(), true);
      await adapter.set('secret.key', 'super-secret-private-pem');
      assert.equal(await adapter.get('secret.key'), 'super-secret-private-pem');

      // Verify on-disk vault file does not contain plaintext
      const files = fs.readdirSync(path.join(tmp, 'vault'));
      assert.equal(files.length, 1);
      const diskBytes = fs.readFileSync(path.join(tmp, 'vault', files[0]!));
      assert.equal(diskBytes.toString('utf8').includes('super-secret-private-pem'), false);

      await adapter.delete('secret.key');
      assert.equal(await adapter.get('secret.key'), null);
    }
  });

  it('refuses Linux basic_text plaintext fallback and reports DPAPI / Keychain unavailability errors', async () => {
    const tmp = makeTempDir();

    // Linux basic_text must be rejected cleanly
    const linuxPlaintextBackend = makeMockSafeStorageBackend({
      available: true,
      backendName: 'basic_text',
    });
    const linuxAdapter = createSecureStorageForPlatform(
      'linux',
      path.join(tmp, 'linux-vault'),
      () => linuxPlaintextBackend
    );
    assert.equal(linuxAdapter.isAvailable(), false);
    await assert.rejects(
      () => linuxAdapter.set('k', 'v'),
      (err: any) => err instanceof SecureStorageUnavailableError && err.code === 'LINUX_SECRET_SERVICE_UNAVAILABLE'
    );

    // Windows DPAPI unavailable
    const winUnavailable = makeMockSafeStorageBackend({ available: false });
    const winAdapter = createSecureStorageForPlatform(
      'win32',
      path.join(tmp, 'win-vault'),
      () => winUnavailable
    );
    await assert.rejects(
      () => winAdapter.set('k', 'v'),
      (err: any) => err instanceof SecureStorageUnavailableError && err.code === 'WINDOWS_DPAPI_UNAVAILABLE'
    );

    // macOS Keychain locked/denied
    const macUnavailable = makeMockSafeStorageBackend({ available: false });
    const macAdapter = createSecureStorageForPlatform(
      'darwin',
      path.join(tmp, 'mac-vault'),
      () => macUnavailable
    );
    await assert.rejects(
      () => macAdapter.set('k', 'v'),
      (err: any) => err instanceof SecureStorageUnavailableError && err.code === 'MACOS_KEYCHAIN_UNAVAILABLE'
    );
  });
});

describe('Phase 5 — Device Identity & DesktopLicenseManager Integration', () => {
  it('stores Ed25519 private key in OS secure storage only and preserves identity across restarts', async () => {
    const tmp = makeTempDir();
    const backend = makeMockSafeStorageBackend({ available: true });
    const platformMgr = createPlatformManager({
      platform: 'darwin',
      arch: 'arm64',
      userDataDir: tmp,
      getSafeStorageBackend: () => backend,
    });

    const mgr1 = new DeviceIdentityManager(platformMgr.paths.licenseDir, platformMgr.secureStorage);
    const id1 = await mgr1.getOrCreateIdentity();
    assert.ok(id1.deviceId.startsWith('dev_'));
    assert.ok(id1.installationId.length >= 16);

    // Non-secret metadata file must NOT contain PRIVATE KEY
    const metaJson = fs.readFileSync(
      path.join(platformMgr.paths.licenseDir, 'device-identity.json'),
      'utf8'
    );
    assert.equal(metaJson.includes('PRIVATE KEY'), false);

    // Sign challenge and verify using public key
    const sigB64 = await mgr1.signChallenge({
      challengeId: 'ch-1',
      deviceId: id1.deviceId,
      nonce: 'nonce-1',
      purpose: 'trial',
    });
    const pubKeyObj = crypto.createPublicKey({
      key: Buffer.from(id1.devicePublicKey, 'base64'),
      format: 'der',
      type: 'spki',
    });
    const valid = crypto.verify(
      null,
      Buffer.from(`bizinvoice-device-proof:v1:ch-1:${id1.deviceId}:nonce-1:trial`, 'utf8'),
      pubKeyObj,
      Buffer.from(sigB64, 'base64')
    );
    assert.equal(valid, true);

    // Second instance must preserve identical deviceId & installationId
    const mgr2 = new DeviceIdentityManager(platformMgr.paths.licenseDir, platformMgr.secureStorage);
    const id2 = await mgr2.getOrCreateIdentity();
    assert.equal(id2.deviceId, id1.deviceId);
    assert.equal(id2.installationId, id1.installationId);
  });

  it('activates trial over HTTP, caches Ed25519 signed license, and reports active status', async () => {
    const tmp = makeTempDir();
    const backend = makeMockSafeStorageBackend({ available: true, backendName: 'gnome_libsecret' });
    const platformMgr = createPlatformManager({
      platform: 'linux',
      arch: 'x64',
      userDataDir: tmp,
      getSafeStorageBackend: () => backend,
    });

    const serverKeys = crypto.generateKeyPairSync('ed25519');
    const serverPubPem = serverKeys.publicKey.export({ format: 'pem', type: 'spki' }) as string;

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
          customer: { id: 'cust-1', name: 'Owner', email: 'owner@test.com', emailVerified: true, accountStatus: 'active', role: 'customer' },
          accessToken: 'acc-tok-1',
          refreshToken: 'ref-tok-1',
        });
      }
      if (req.url === '/api/licensing/keys') {
        return send(200, { activeKeyId: 'ed25519-v1', publicKeys: { 'ed25519-v1': serverPubPem } });
      }
      if (req.url === '/api/licensing/device/challenge') {
        return send(200, {
          challengeId: crypto.randomUUID(),
          nonce: 'srv-nonce-123',
          purpose: body.purpose,
          expiresAt: new Date(Date.now() + 300_000).toISOString(),
        });
      }
      if (req.url === '/api/licensing/trial/activate') {
        const now = Date.now();
        const payload = {
          licenseId: 'lic_trial_001',
          customerId: 'cust-1',
          deviceId: body.deviceId,
          plan: { code: 'trial', name: 'Free Trial', version: 1 },
          issuedAt: new Date(now).toISOString(),
          expiresAt: new Date(now + 7 * 86_400_000).toISOString(),
          offlineUntil: new Date(now + 7 * 86_400_000).toISOString(),
          features: { maxInvoices: 50, advancedReports: true, customTemplates: true, multipleUsers: false, maxDevices: 1 },
          licenseVersion: 1,
          keyId: 'ed25519-v1',
        };
        const signature = crypto
          .sign(null, Buffer.from(LICENSE_DOMAIN_PREFIX + canonicalSerialize(payload), 'utf8'), serverKeys.privateKey)
          .toString('base64');

        return send(201, {
          trial: { id: 'tr-1', status: 'active', startedAt: payload.issuedAt, expiresAt: payload.expiresAt, durationDays: 7 },
          subscription: { id: 'sub-1', status: 'trialing', paidThroughAt: payload.expiresAt },
          signedLicense: { format: 'BIZINVOICE_LICENSE_V1', payload, signature },
          serverTime: payload.issuedAt,
        });
      }

      res.writeHead(404);
      res.end(JSON.stringify({ success: false, message: 'not found' }));
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as any).port;

    try {
      const licMgr = new DesktopLicenseManager(platformMgr, '1.0.0', `http://127.0.0.1:${port}/api`);
      const initial = await licMgr.initialize();
      assert.equal(initial.licenseStatus, 'unlicensed');

      await licMgr.loginAccount({ email: 'owner@test.com', password: 'Password123!' });
      const active = await licMgr.activateTrial('Office Linux Workstation');

      assert.equal(active.licenseStatus, 'active');
      assert.equal(active.plan?.code, 'trial');
      assert.equal(active.remainingDays, 7);
      assert.equal(active.entitlements.canCreateInvoices, true);
      assert.equal(active.entitlements.features.maxInvoices, 50);

      // Re-instantiate manager from cached disk state (no network calls needed)
      const offlineMgr = new DesktopLicenseManager(platformMgr, '1.0.0', 'http://127.0.0.1:1/api');
      const restored = await offlineMgr.initialize();
      assert.equal(restored.licenseStatus, 'active');
      assert.equal(restored.plan?.code, 'trial');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

