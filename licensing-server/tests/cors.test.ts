import './setup-env';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp, isCorsOriginAllowed, parseAllowedOrigins } from '../src/app';

describe('Licensing Server CORS & Proxy Security Settings', () => {
  it('allows wildcard "*" and strips trailing slashes from configured origins', () => {
    const wildcard = parseAllowedOrigins(' * ');
    assert.equal(isCorsOriginAllowed('https://business-management-and-invoicing-w-eta.vercel.app', wildcard), true);

    const specific = parseAllowedOrigins(
      'https://business-management-and-invoicing-w-eta.vercel.app/, http://localhost:5174'
    );
    assert.equal(isCorsOriginAllowed('https://business-management-and-invoicing-w-eta.vercel.app', specific), true);
    assert.equal(isCorsOriginAllowed('http://localhost:5174', specific), true);
    assert.equal(isCorsOriginAllowed('https://evil.example.com', specific), false);
    assert.equal(isCorsOriginAllowed(undefined, specific), true);
  });

  it('uses hop-count trust proxy (never permissive boolean true) so express-rate-limit succeeds behind Render proxy', async () => {
    const app = createApp();
    const trustProxy = app.get('trust proxy');
    assert.notEqual(trustProxy, true);

    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const addr = server.address() as { port: number };
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/health`, {
        headers: { 'X-Forwarded-For': '203.0.113.10' },
      });
      assert.equal(res.status, 200);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

