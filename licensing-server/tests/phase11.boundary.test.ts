import './setup-env';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import * as models from '../src/models';

const REPO_ROOT = path.resolve(__dirname, '../..');

function walkFiles(dir: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'dist', 'dist-test', 'release'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (/\.(ts|tsx|js|yml|yaml|json)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

describe('Phase 11 — Security Boundary & Secret Isolation Audits', () => {
  it('verifies MongoDB Atlas schemas contain zero business/invoice fields or private signing keys', () => {
    const forbiddenBusinessFields = [
      'invoiceNumber',
      'lineTotal',
      'purchaseCostSnapshot',
      'gstin',
      'panNumber',
      'bankAccountNo',
      'shippingAddress',
      'privateKey',
      'signingPrivateKey',
    ];

    for (const exported of Object.values(models)) {
      const schema = (exported as any)?.schema;
      if (!schema || typeof schema.paths !== 'object') continue;
      const paths = Object.keys(schema.paths);
      for (const forbidden of forbiddenBusinessFields) {
        assert.equal(
          paths.includes(forbidden),
          false,
          `Forbidden field "${forbidden}" found in MongoDB model ${(exported as any).modelName}`
        );
      }
    }
  });

  it('verifies desktop, frontend, and electron-builder config never expose server secrets or bundle admin-portal', () => {
    const clientFiles = [
      ...walkFiles(path.join(REPO_ROOT, 'desktop', 'src')),
      ...walkFiles(path.join(REPO_ROOT, 'frontend', 'src')),
    ];

    const forbiddenSecrets = [
      'RAZORPAY_KEY_SECRET',
      'RAZORPAY_WEBHOOK_SECRET',
      'LICENSE_PRIVATE_KEY_PEM',
      'mongodb+srv://',
      'BEGIN PRIVATE KEY',
    ];

    for (const file of clientFiles) {
      const content = fs.readFileSync(file, 'utf8');
      for (const secretPattern of forbiddenSecrets) {
        assert.equal(
          content.includes(secretPattern),
          false,
          `Forbidden secret pattern "${secretPattern}" found in client file ${file}`
        );
      }
    }

    const builderYml = fs.readFileSync(path.join(REPO_ROOT, 'desktop', 'electron-builder.yml'), 'utf8');
    assert.equal(builderYml.includes('admin-portal'), false);
    assert.equal(builderYml.includes('licensing-server'), false);
  });
});

