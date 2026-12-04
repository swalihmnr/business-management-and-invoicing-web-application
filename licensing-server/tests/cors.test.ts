import './setup-env';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isCorsOriginAllowed, parseAllowedOrigins } from '../src/app';

describe('Licensing Server CORS Origin Matching', () => {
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
});

