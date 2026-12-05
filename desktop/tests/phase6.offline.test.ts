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
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bizinvoice-p6-'));
  dirs.push(d);
  return d;
}

afterEach(() => {
  while (dirs.length > 0) {
    fs.rmSync(dirs.pop()!, { recursive: true, force: true });
  }
});

function createControlledMockServer() {
  const serverKeys = crypto.generateKeyPairSync('ed25519');
  const pubPem = serverKeys.publicKey.export({ format: 'pem', type: 'spki' }) as string;

  let serverTimeMs = Date.UTC(2026, 11, 1, 10, 0, 0);
  let revokedMode = false;
  let suspendedReason: string | null = null;
  let serverDown = false;
  let licenseCounter = 1;

  const sign = (payload: Record<string, unknown>) =>
    crypto
      .sign(
        null,
        Buffer.from(LICENSE_DOMAIN_PREFIX + canonicalSerialize(payload), 'utf8'),
        serverKeys.privateKey
      )
      .toString('base64');

  const server = http.createServer(async (req, res) => {
    if (serverDown) {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, message: 'Service Unavailable' }));
      return;
    }

    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};

    const send = (status: number, data: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, message: 'ok', data }));
    };

    if (req.url === '/api/auth/login') {
      return send(200, {
        customer: { id: 'cust-p6', name: 'Alice', email: 'alice@test.com', emailVerified: true, accountStatus: 'active', role: 'customer' },
        accessToken: 'acc-p6',
        refreshToken: 'ref-p6',
      });
    }
    if (req.url === '/api/licensing/keys') {
      return send(200, { activeKeyId: 'ed25519-v1', publicKeys: { 'ed25519-v1': pubPem } });
    }
    if (req.url === '/api/licensing/device/challenge') {
      return send(200, {
        challengeId: crypto.randomUUID(),
        nonce: crypto.randomBytes(16).toString('hex'),
        purpose: body.purpose,
        expiresAt: new Date(serverTimeMs + 300_000).toISOString(),
      });
    }
    if (req.url === '/api/licensing/trial/activate') {
      const issuedAt = new Date(serverTimeMs).toISOString();
      const expiresAt = new Date(serverTimeMs + 30 * 86_400_000).toISOString(); // 30d subscription simulation
      const offlineUntil = new Date(serverTimeMs + 7 * 86_400_000).toISOString(); // 7d offline lease
      const payload = {
        licenseId: `lic_${licenseCounter++}`,
        customerId: 'cust-p6',
        deviceId: body.deviceId,
        plan: { code: 'pro', name: 'Pro', version: 1 },
        issuedAt,
        expiresAt,
        offlineUntil,
        features: { maxInvoices: 1000, advancedReports: true, customTemplates: true, multipleUsers: false, maxDevices: 2 },
        licenseVersion: 1,
        keyId: 'ed25519-v1',
      };
      return send(201, {
        trial: { id: 'tr-p6', status: 'active', startedAt: issuedAt, expiresAt, durationDays: 7 },
        subscription: { id: 'sub-p6', status: 'active', paidThroughAt: expiresAt },
        signedLicense: { format: 'BIZINVOICE_LICENSE_V1', payload, signature: sign(payload) },
        serverTime: issuedAt,
      });
    }
    if (req.url === '/api/licensing/validate') {
      if (suspendedReason) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            success: false,
            code: 'ACCOUNT_DISABLED',
            message: suspendedReason,
          })
        );
        return;
      }
      if (revokedMode) {
        return send(200, {
          valid: false,
          licenseStatus: 'revoked',
          subscriptionStatus: 'revoked',
          deviceStatus: 'active',
          reason: 'License revoked by admin',
          serverTime: new Date(serverTimeMs).toISOString(),
        });
      }
      return send(200, {
        valid: true,
        licenseStatus: 'active',
        subscriptionStatus: 'active',
        deviceStatus: 'active',
        serverTime: new Date(serverTimeMs).toISOString(),
      });
    }
    if (req.url === '/api/licensing/refresh') {
      const issuedAt = new Date(serverTimeMs).toISOString();
      const expiresAt = new Date(Date.UTC(2026, 11, 31, 10, 0, 0)).toISOString();
      const offlineUntil = new Date(
        Math.min(Date.parse(expiresAt), serverTimeMs + 7 * 86_400_000)
      ).toISOString();
      const payload = {
        licenseId: `lic_${licenseCounter++}`,
        customerId: 'cust-p6',
        deviceId: body.deviceId,
        plan: { code: 'pro', name: 'Pro', version: 1 },
        issuedAt,
        expiresAt,
        offlineUntil,
        features: { maxInvoices: 1000, advancedReports: true, customTemplates: true, multipleUsers: false, maxDevices: 2 },
        licenseVersion: 1,
        keyId: 'ed25519-v1',
      };
      return send(200, {
        valid: true,
        signedLicense: { format: 'BIZINVOICE_LICENSE_V1', payload, signature: sign(payload) },
        subscriptionStatus: 'active',
        deviceStatus: 'active',
        serverTime: issuedAt,
      });
    }

    res.writeHead(404);
    res.end('{}');
  });

  return {
    server,
    setServerTimeMs: (ms: number) => {
      serverTimeMs = ms;
    },
    setRevokedMode: (val: boolean) => {
      revokedMode = val;
    },
    setSuspendedReason: (reason: string | null) => {
      suspendedReason = reason;
    },
    setServerDown: (val: boolean) => {
      serverDown = val;
    },
  };
}

describe('Phase 6 — Offline Licensing, Clock Guard, Outage Resilience & Revocation', () => {
  it('supports offline operation within 7-day lease, enforces 24h sync trigger, and expires past offlineUntil & expiresAt', async () => {
    const tmp = tmpDir();
    const backend = makeMockBackend();
    const platformMgr = createPlatformManager({
      platform: 'win32',
      arch: 'x64',
      userDataDir: tmp,
      getSafeStorageBackend: () => backend,
    });

    const mock = createControlledMockServer();
    await new Promise<void>((r) => mock.server.listen(0, '127.0.0.1', r));
    const port = (mock.server.address() as any).port;

    let clockMs = Date.UTC(2026, 11, 1, 10, 0, 0);
    let uptimeSec = 1000;

    try {
      const mgr = new DesktopLicenseManager(platformMgr, '1.0.0', `http://127.0.0.1:${port}/api`, {
        getNow: () => new Date(clockMs),
        getUptimeSec: () => uptimeSec,
      });
      await mgr.initialize();
      await mgr.loginAccount({ email: 'alice@test.com', password: 'Password123!' });
      const active = await mgr.activateTrial();
      assert.equal(active.licenseStatus, 'active');
      assert.equal(active.networkStatus, 'online');
      assert.equal(active.revalidationDue, false);

      // Advance 25 hours offline & server unavailable (503) -> MUST preserve valid offline license
      clockMs += 25 * 60 * 60 * 1000;
      uptimeSec += 25 * 60 * 60;
      mock.setServerDown(true);

      const outageStatus = await mgr.syncIfDue();
      assert.equal(outageStatus.licenseStatus, 'active');
      assert.equal(outageStatus.networkStatus, 'server_unreachable');
      assert.equal(outageStatus.revalidationDue, true);
      assert.equal(outageStatus.entitlements.canCreateInvoices, true);

      // Advance past 7-day offlineUntil while subscription still active -> blocks new invoices but keeps existing data accessible
      clockMs = Date.UTC(2026, 11, 8, 11, 0, 0);
      uptimeSec += 6 * 86_400;
      const leaseExpired = await mgr.getStatus();
      assert.equal(leaseExpired.licenseStatus, 'offline_lease_expired');
      assert.equal(leaseExpired.entitlements.canCreateInvoices, false);
      assert.equal(leaseExpired.entitlements.canAccessExistingData, true);

      // Bring server back online -> background sync refreshes license and extends offlineUntil!
      mock.setServerDown(false);
      mock.setServerTimeMs(clockMs);
      const resynced = await mgr.syncWithServer(false);
      assert.equal(resynced.licenseStatus, 'active');
      assert.equal(resynced.networkStatus, 'online');
      assert.equal(resynced.entitlements.canCreateInvoices, true);

      // Advance past actual subscription expiresAt (Dec 31 2026) -> strictly expired, no offline grace extension
      clockMs += 25 * 86_400_000;
      uptimeSec += 25 * 86_400;
      const subExpired = await mgr.getStatus();
      assert.equal(subExpired.licenseStatus, 'expired');
      assert.equal(subExpired.subscriptionStatus, 'expired');
      assert.equal(subExpired.entitlements.canCreateInvoices, false);
    } finally {
      await new Promise<void>((r) => mock.server.close(() => r()));
    }
  });

  it('detects system clock rollback and heals once online server validation succeeds', async () => {
    const tmp = tmpDir();
    const backend = makeMockBackend();
    const platformMgr = createPlatformManager({
      platform: 'darwin',
      arch: 'arm64',
      userDataDir: tmp,
      getSafeStorageBackend: () => backend,
    });

    const mock = createControlledMockServer();
    await new Promise<void>((r) => mock.server.listen(0, '127.0.0.1', r));
    const port = (mock.server.address() as any).port;

    let clockMs = Date.UTC(2026, 11, 5, 10, 0, 0);
    let uptimeSec = 500;
    mock.setServerTimeMs(clockMs);

    try {
      const mgr = new DesktopLicenseManager(platformMgr, '1.0.0', `http://127.0.0.1:${port}/api`, {
        getNow: () => new Date(clockMs),
        getUptimeSec: () => uptimeSec,
      });
      await mgr.initialize();
      await mgr.loginAccount({ email: 'alice@test.com', password: 'Password123!' });
      await mgr.activateTrial();

      // Advance 2 hours normally
      clockMs += 2 * 3600_000;
      uptimeSec += 2 * 3600;
      assert.equal((await mgr.getStatus()).licenseStatus, 'active');

      // User rolls clock backwards by 12 hours to extend offline use
      clockMs -= 12 * 3600_000;
      uptimeSec += 60;
      const rolledBack = await mgr.getStatus();
      assert.equal(rolledBack.clockRollbackDetected, true);
      assert.equal(rolledBack.licenseStatus, 'clock_rollback_detected');
      assert.equal(rolledBack.entitlements.canCreateInvoices, false);
      assert.equal(rolledBack.entitlements.canAccessExistingData, true);

      // User corrects system clock and connects online -> server sync heals clock state
      clockMs += 12 * 3600_000;
      mock.setServerTimeMs(clockMs);
      const healed = await mgr.syncWithServer(true);
      assert.equal(healed.clockRollbackDetected, false);
      assert.equal(healed.licenseStatus, 'active');
    } finally {
      await new Promise<void>((r) => mock.server.close(() => r()));
    }
  });

  it('rejects revoked licenses after online sync and prevents restoring cached license file backups', async () => {
    const tmp = tmpDir();
    const backend = makeMockBackend();
    const platformMgr = createPlatformManager({
      platform: 'linux',
      arch: 'x64',
      userDataDir: tmp,
      getSafeStorageBackend: () => backend,
    });

    const mock = createControlledMockServer();
    await new Promise<void>((r) => mock.server.listen(0, '127.0.0.1', r));
    const port = (mock.server.address() as any).port;

    try {
      const mgr = new DesktopLicenseManager(platformMgr, '1.0.0', `http://127.0.0.1:${port}/api`);
      await mgr.initialize();
      await mgr.loginAccount({ email: 'alice@test.com', password: 'Password123!' });
      await mgr.activateTrial();

      // Attacker makes a backup copy of license.signed.json before revocation
      const cachedPath = path.join(platformMgr.paths.licenseDir, 'license.signed.json');
      const stolenCopy = fs.readFileSync(cachedPath, 'utf8');

      // Server revokes license
      mock.setRevokedMode(true);
      const afterSync = await mgr.syncWithServer(false);
      assert.equal(afterSync.licenseStatus, 'revoked');
      assert.equal(afterSync.entitlements.canCreateInvoices, false);
      assert.equal(fs.existsSync(cachedPath), false);

      // Restoring old signed file must STILL be rejected because revokedLicenseIds tombstone is persisted in OS vault
      fs.writeFileSync(cachedPath, stolenCopy, 'utf8');
      const restartMgr = new DesktopLicenseManager(platformMgr, '1.0.0', `http://127.0.0.1:${port}/api`);
      const restored = await restartMgr.initialize();
      assert.equal(restored.licenseStatus, 'revoked');
      assert.equal(restored.entitlements.canCreateInvoices, false);
    } finally {
      await new Promise<void>((r) => mock.server.close(() => r()));
    }
  });

  it('revokes cached desktop license immediately on 403 ACCOUNT_DISABLED heartbeat sync and preserves admin reason', async () => {
    const tmp = tmpDir();
    const backend = makeMockBackend();
    const platformMgr = createPlatformManager({
      platform: 'linux',
      arch: 'x64',
      userDataDir: tmp,
      getSafeStorageBackend: () => backend,
    });

    const mock = createControlledMockServer();
    await new Promise<void>((r) => mock.server.listen(0, '127.0.0.1', r));
    const port = (mock.server.address() as any).port;

    let clockMs = Date.UTC(2026, 11, 1, 10, 0, 0);

    try {
      const mgr = new DesktopLicenseManager(platformMgr, '1.0.0', `http://127.0.0.1:${port}/api`, {
        getNow: () => new Date(clockMs),
      });
      await mgr.initialize();
      await mgr.loginAccount({ email: 'alice@test.com', password: 'Password123!' });
      const active = await mgr.activateTrial();
      assert.equal(active.licenseStatus, 'active');

      // Advance only 65 seconds (well under 24h) and suspend account on server with reason
      clockMs += 65_000;
      mock.setSuspendedReason('Subscription unpaid - please contact billing support');

      const blocked = await mgr.syncIfDue();
      assert.equal(blocked.licenseStatus, 'revoked');
      assert.equal(blocked.entitlements.canCreateInvoices, false);
      assert.equal(blocked.error, 'Subscription unpaid - please contact billing support');

      const markerPath = path.join(platformMgr.paths.licenseDir, 'revocation-state.json');
      assert.equal(fs.existsSync(markerPath), true);
      const marker = JSON.parse(fs.readFileSync(markerPath, 'utf8'));
      assert.equal(marker.reason, 'Subscription unpaid - please contact billing support');
    } finally {
      await new Promise<void>((r) => mock.server.close(() => r()));
    }
  });
});
