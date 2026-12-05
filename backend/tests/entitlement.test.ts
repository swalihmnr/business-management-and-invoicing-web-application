import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  enforceInvoiceCreationInTransaction,
  evaluateLocalLicenseEntitlement,
} from '../src/services/entitlement.service';

const tempDirs: string[] = [];
function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bizinvoice-be-ent-'));
  tempDirs.push(dir);
  return dir;
}

function canonicalize(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((i) => (i === undefined ? null : canonicalize(i)));
  const rec = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(rec).sort()) {
    if (rec[k] !== undefined) out[k] = canonicalize(rec[k]);
  }
  return out;
}

function writeSignedLicenseFixture(dir: string, options: {
  maxInvoices: number;
  advancedReports?: boolean;
  expiresOffsetMs?: number;
  tamper?: boolean;
}) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pubPem = publicKey.export({ format: 'pem', type: 'spki' }) as string;

  const deviceId = 'dev-be-test-001';
  fs.writeFileSync(
    path.join(dir, 'device-identity.json'),
    JSON.stringify({ installationId: 'inst-1', deviceId, devicePublicKey: 'pub' })
  );
  fs.writeFileSync(
    path.join(dir, 'public-keys.cache.json'),
    JSON.stringify({ 'ed25519-v1': pubPem })
  );

  const now = Date.now();
  const expOffset = options.expiresOffsetMs ?? 10 * 86_400_000;
  const payload = {
    licenseId: 'lic-be-001',
    customerId: 'cust-1',
    deviceId,
    plan: { code: 'basic', name: 'Basic', version: 1 },
    issuedAt: new Date(now - 60_000).toISOString(),
    expiresAt: new Date(now + expOffset).toISOString(),
    offlineUntil: new Date(now + Math.min(expOffset, 7 * 86_400_000)).toISOString(),
    features: {
      maxInvoices: options.maxInvoices,
      advancedReports: options.advancedReports ?? false,
      customTemplates: false,
      multipleUsers: false,
      maxDevices: 1,
    },
    licenseVersion: 1,
    keyId: 'ed25519-v1',
  };

  const signature = crypto
    .sign(
      null,
      Buffer.from('BIZINVOICE_LICENSE_V1\n' + JSON.stringify(canonicalize(payload)), 'utf8'),
      privateKey
    )
    .toString('base64');

  if (options.tamper) {
    payload.features.maxInvoices = 999999;
  }

  fs.writeFileSync(
    path.join(dir, 'license.signed.json'),
    JSON.stringify({ format: 'BIZINVOICE_LICENSE_V1', payload, signature })
  );
}

afterEach(() => {
  delete process.env['BIZINVOICE_LICENSE_ENFORCEMENT'];
  delete process.env['BIZINVOICE_LICENSE_DIR'];
  delete process.env['BIZINVOICE_LICENSE_PUBLIC_KEYS_JSON'];
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Phase 7 — Local Backend Ed25519 & Atomic Invoice Limit Enforcement', () => {
  it('stays unrestricted when BIZINVOICE_LICENSE_ENFORCEMENT is not enabled (standalone web mode)', () => {
    const ent = evaluateLocalLicenseEntitlement();
    assert.equal(ent.enforced, false);
    assert.equal(ent.valid, true);
    assert.equal(ent.features.maxInvoices, -1);
  });

  it('verifies Ed25519 license and rejects tampered payloads in desktop mode', () => {
    const dir = makeTmpDir();
    writeSignedLicenseFixture(dir, { maxInvoices: 100, tamper: false });
    process.env['BIZINVOICE_LICENSE_ENFORCEMENT'] = 'true';
    process.env['BIZINVOICE_LICENSE_DIR'] = dir;

    const validEnt = evaluateLocalLicenseEntitlement();
    assert.equal(validEnt.enforced, true);
    assert.equal(validEnt.valid, true);
    assert.equal(validEnt.features.maxInvoices, 100);
    assert.equal(validEnt.features.advancedReports, false);

    // Tamper payload on disk -> must fail cryptographic verification immediately
    writeSignedLicenseFixture(dir, { maxInvoices: 100, tamper: true });
    const tamperedEnt = evaluateLocalLicenseEntitlement();
    assert.equal(tamperedEnt.enforced, true);
    assert.equal(tamperedEnt.valid, false);
    assert.equal(tamperedEnt.features.maxInvoices, 0);

    // Revocation marker -> blocks access immediately and surfaces admin reason
    writeSignedLicenseFixture(dir, { maxInvoices: 100, tamper: false });
    fs.writeFileSync(
      path.join(dir, 'revocation-state.json'),
      JSON.stringify({ reason: 'Account suspended due to overdue invoice' })
    );
    const revokedEnt = evaluateLocalLicenseEntitlement();
    assert.equal(revokedEnt.enforced, true);
    assert.equal(revokedEnt.valid, false);
    assert.equal(revokedEnt.reason, 'Account suspended due to overdue invoice');
  });

  it('enforces invoice limits atomically inside transaction via Business row lock without uuid cast', async () => {
    const dir = makeTmpDir();
    writeSignedLicenseFixture(dir, { maxInvoices: 2 });
    process.env['BIZINVOICE_LICENSE_ENFORCEMENT'] = 'true';
    process.env['BIZINVOICE_LICENSE_DIR'] = dir;

    let count = 1;
    let lockAcquired = false;
    let rawSqlQuery = '';
    const txStub: any = {
      $executeRaw: async (strings: TemplateStringsArray) => {
        rawSqlQuery = strings.join('?');
        lockAcquired = true;
        return 1;
      },
      invoice: {
        count: async () => count,
      },
    };

    // Count 1 < 2 -> allowed
    await enforceInvoiceCreationInTransaction('00000000-0000-0000-0000-000000000001', txStub);
    assert.equal(lockAcquired, true);
    assert.equal(rawSqlQuery.includes('::uuid'), false);

    // Count 2 >= 2 -> rejected with 403
    count = 2;
    await assert.rejects(
      () => enforceInvoiceCreationInTransaction('00000000-0000-0000-0000-000000000001', txStub),
      (err: any) => err?.statusCode === 403 && err?.message?.includes('invoice limit')
    );
  });
});

