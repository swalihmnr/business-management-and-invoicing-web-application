import './setup-env';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';

import {
  Customer,
  RefreshSession,
  Plan,
  Trial,
  Subscription,
  Device,
  License,
  Payment,
  WebhookEvent,
  AuditLog,
} from '../src/models';
import {
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  sha256Hex,
} from '../src/utils/tokens';
import { DEFAULT_PLANS } from '../src/services/plan.service';
import { loginCustomer, refreshSession } from '../src/services/auth.service';
import { app } from '../src/app';

async function requestJson(
  server: http.Server,
  method: string,
  path: string,
  body?: unknown,
  headers?: Record<string, string>
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: any }> {
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Server address unavailable');
  }
  const url = `http://127.0.0.1:${addr.port}${path}`;
  const res = await fetch(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  return {
    status: res.status,
    headers: Object.fromEntries(res.headers.entries()),
    body: json,
  };
}

describe('Phase 2 — Licensing Models, Indexes & Security Boundaries', () => {
  it('registers all 9 licensing collections plus RefreshSession', () => {
    const models = [
      Customer,
      Plan,
      Trial,
      Subscription,
      Device,
      License,
      Payment,
      WebhookEvent,
      AuditLog,
      RefreshSession,
    ];
    for (const m of models) {
      assert.ok(m.modelName, 'Model must have a name');
      assert.ok(m.schema, 'Model must have a schema');
    }
  });

  it('excludes sensitive fields by default and never stores Ed25519 private keys in MongoDB', () => {
    assert.equal(Customer.schema.path('passwordHash').options.select, false);
    assert.equal(Customer.schema.path('email').options.lowercase, true);

    assert.equal(License.schema.path('privateKey'), undefined);
    assert.equal(License.schema.path('signingPrivateKey'), undefined);
    assert.equal(Device.schema.path('privateKey'), undefined);
  });

  it('defines critical unique and compound indexes', () => {
    const customerIndexes = Customer.schema.indexes();
    assert.ok(customerIndexes.some(([fields, opts]) => fields.email === 1 && opts.unique));

    const webhookIndexes = WebhookEvent.schema.indexes();
    assert.ok(
      webhookIndexes.some(
        ([fields, opts]) => fields.provider === 1 && fields.providerEventId === 1 && opts.unique
      )
    );

    const deviceIndexes = Device.schema.indexes();
    assert.ok(
      deviceIndexes.some(
        ([fields, opts]) => fields.customerId === 1 && fields.deviceId === 1 && opts.unique
      )
    );
    assert.ok(deviceIndexes.some(([fields, opts]) => fields.devicePublicKey === 1 && opts.unique));

    const trialIndexes = Trial.schema.indexes();
    assert.ok(trialIndexes.some(([fields, opts]) => fields.customerId === 1 && opts.unique));

    const paymentIndexes = Payment.schema.indexes();
    assert.ok(
      paymentIndexes.some(
        ([fields, opts]) => fields.provider === 1 && fields.providerEventId === undefined && fields.providerPaymentId === 1 && opts.unique
      )
    );
  });

  it('validates Plan defaults and rejects negative prices', () => {
    const invalidPlan = new Plan({
      code: 'bad',
      name: 'Invalid',
      description: 'Invalid price',
      monthlyPrice: -10,
      annualPrice: 100,
      currency: 'INR',
      billingInterval: 'month',
      features: { maxInvoices: 10, advancedReports: false, customTemplates: false, multipleUsers: false, maxDevices: 1 },
    });
    const err = invalidPlan.validateSync();
    assert.ok(err?.errors['monthlyPrice']);

    assert.equal(DEFAULT_PLANS.length, 4);
    assert.deepEqual(
      DEFAULT_PLANS.map((p) => p.code),
      ['trial', 'basic', 'pro', 'business']
    );
  });
});

describe('Phase 2 — Token Security & Separation', () => {
  it('enforces access vs refresh token separation', () => {
    const access = signAccessToken({
      sub: '507f1f77bcf86cd799439011',
      email: 'owner@example.com',
      role: 'customer',
    });
    const decodedAccess = verifyAccessToken(access);
    assert.equal(decodedAccess.sub, '507f1f77bcf86cd799439011');
    assert.equal(decodedAccess.type, 'access');

    assert.throws(() => verifyRefreshToken(access));

    const { token: refresh, jti } = signRefreshToken('507f1f77bcf86cd799439011', 'fam-1');
    const decodedRefresh = verifyRefreshToken(refresh);
    assert.equal(decodedRefresh.jti, jti);
    assert.equal(decodedRefresh.familyId, 'fam-1');
    assert.throws(() => verifyAccessToken(refresh));

    assert.notEqual(sha256Hex(refresh), refresh);
    assert.equal(sha256Hex(refresh).length, 64);
  });

  it('revokes entire token family on refresh token reuse', async () => {
    const fakeCustomerId = new mongoose.Types.ObjectId().toString();
    const { token: replayed } = signRefreshToken(fakeCustomerId, 'fam-compromised');

    const origFindOne = RefreshSession.findOne;
    const origUpdateMany = RefreshSession.updateMany;
    let revokedFamily: string | null = null;

    (RefreshSession as any).findOne = async () => ({
      customerId: fakeCustomerId,
      familyId: 'fam-compromised',
      revokedAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });
    (RefreshSession as any).updateMany = async (filter: any) => {
      revokedFamily = filter.familyId;
      return { modifiedCount: 1 };
    };

    try {
      await assert.rejects(
        () => refreshSession({ refreshToken: replayed }),
        (err: any) => err?.code === 'TOKEN_REUSE_DETECTED'
      );
      assert.equal(revokedFamily, 'fam-compromised');
    } finally {
      (RefreshSession as any).findOne = origFindOne;
      (RefreshSession as any).updateMany = origUpdateMany;
    }
  });

  it('logs failed login attempts without revealing account existence', async () => {
    const origFindOne = Customer.findOne;
    const origAuditCreate = AuditLog.create;
    let loggedAction: string | null = null;

    (Customer as any).findOne = () => ({
      select: async () => null,
    });
    (AuditLog as any).create = async (entry: any) => {
      loggedAction = entry.action;
      return entry;
    };

    try {
      await assert.rejects(
        () => loginCustomer({ email: 'nobody@example.com', password: 'WrongPassword123' }),
        (err: any) => err?.statusCode === 401 && err?.code === 'INVALID_CREDENTIALS'
      );
      assert.equal(loggedAction, 'CUSTOMER_LOGIN_FAILED');
    } finally {
      (Customer as any).findOne = origFindOne;
      (AuditLog as any).create = origAuditCreate;
    }
  });
});

describe('Phase 2 — HTTP API Foundation (Express App)', () => {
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

  it('returns health status and echoes correlation ID', async () => {
    const res = await requestJson(server, 'GET', '/api/health', undefined, {
      'x-correlation-id': 'test-corr-12345',
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.headers['x-correlation-id'], 'test-corr-12345');
    assert.ok(['connected', 'disconnected'].includes(res.body.data.database));
  });

  it('rejects malformed registration payloads via Zod validation', async () => {
    const res = await requestJson(server, 'POST', '/api/auth/register', {
      name: '12345',
      email: 'not-an-email',
      password: 'short',
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.success, false);
    assert.equal(res.body.code, 'VALIDATION_ERROR');
    assert.ok(Array.isArray(res.body.details));
    assert.ok(res.headers['x-correlation-id']);
  });

  it('rejects unauthenticated requests to /api/customers/me', async () => {
    const noAuth = await requestJson(server, 'GET', '/api/customers/me');
    assert.equal(noAuth.status, 401);
    assert.equal(noAuth.body.success, false);

    const badJwt = await requestJson(server, 'GET', '/api/customers/me', undefined, {
      Authorization: 'Bearer invalid.jwt.token',
    });
    assert.equal(badJwt.status, 401);
  });

  it('returns active plans from GET /api/plans', async () => {
    const originalFind = Plan.find;
    (Plan as any).find = () => ({
      sort: () => ({
        exec: async () => DEFAULT_PLANS,
      }),
    });

    try {
      const res = await requestJson(server, 'GET', '/api/plans');
      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);
      assert.equal(res.body.data.length, 4);
    } finally {
      (Plan as any).find = originalFind;
    }
  });

  it('serves authenticated GET /api/customers/me when Customer exists and is active', async () => {
    const fakeId = new mongoose.Types.ObjectId().toString();
    const token = signAccessToken({
      sub: fakeId,
      email: 'alice@example.com',
      role: 'customer',
    });

    const mockDoc = {
      _id: fakeId,
      name: 'Alice',
      email: 'alice@example.com',
      role: 'customer',
      emailVerified: true,
      accountStatus: 'active',
      createdAt: new Date(),
    };

    const originalFindById = Customer.findById;
    (Customer as any).findById = () => ({
      select: async () => mockDoc,
      then: (resolve: any) => resolve(mockDoc),
    });

    try {
      const res = await requestJson(server, 'GET', '/api/customers/me', undefined, {
        Authorization: `Bearer ${token}`,
      });
      assert.equal(res.status, 200);
      assert.equal(res.body.data.email, 'alice@example.com');
      assert.equal(res.body.data.passwordHash, undefined);
    } finally {
      (Customer as any).findById = originalFindById;
    }
  });
});

