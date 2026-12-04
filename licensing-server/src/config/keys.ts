import crypto, { KeyObject } from 'crypto';
import fs from 'fs';
import { env } from './environment';

export interface SigningKeyPairConfig {
  activeKeyId: string;
  privateKey: KeyObject;
  publicKeysPem: Record<string, string>; // keyId -> SPKI PEM
}

let cachedKeys: SigningKeyPairConfig | null = null;

function normalizePem(raw: string): string {
  return raw.replace(/\\n/g, '\n').trim();
}

export function loadSigningKeys(): SigningKeyPairConfig {
  if (cachedKeys) return cachedKeys;

  const activeKeyId = env.LICENSE_ACTIVE_KEY_ID;
  let privatePem = env.LICENSE_PRIVATE_KEY_PEM ? normalizePem(env.LICENSE_PRIVATE_KEY_PEM) : '';

  if (!privatePem && env.LICENSE_PRIVATE_KEY_PATH) {
    privatePem = fs.readFileSync(env.LICENSE_PRIVATE_KEY_PATH, 'utf8').trim();
  }

  if (!privatePem) {
    if (env.NODE_ENV === 'test') {
      // Deterministic test-only fallback when running unit tests without external key files
      const generated = crypto.generateKeyPairSync('ed25519');
      const pubPem = generated.publicKey.export({ format: 'pem', type: 'spki' }) as string;
      cachedKeys = {
        activeKeyId,
        privateKey: generated.privateKey,
        publicKeysPem: { [activeKeyId]: pubPem },
      };
      return cachedKeys;
    }
    throw new Error(
      'Ed25519 signing private key not configured (set LICENSE_PRIVATE_KEY_PEM or LICENSE_PRIVATE_KEY_PATH)'
    );
  }

  const privateKey = crypto.createPrivateKey({ key: privatePem, format: 'pem' });
  if (privateKey.asymmetricKeyType !== 'ed25519') {
    throw new Error('Configured license signing private key must be Ed25519');
  }

  const derivedPubPem = crypto
    .createPublicKey(privateKey)
    .export({ format: 'pem', type: 'spki' }) as string;

  const publicKeysPem: Record<string, string> = {
    [activeKeyId]: derivedPubPem,
  };

  if (env.LICENSE_PUBLIC_KEYS_JSON) {
    const extra = JSON.parse(env.LICENSE_PUBLIC_KEYS_JSON) as Record<string, string>;
    for (const [kid, pem] of Object.entries(extra)) {
      const normalized = normalizePem(pem);
      const pubObj = crypto.createPublicKey({ key: normalized, format: 'pem' });
      if (pubObj.asymmetricKeyType !== 'ed25519') {
        throw new Error(`Rotated public key "${kid}" must be Ed25519`);
      }
      publicKeysPem[kid] = pubObj.export({ format: 'pem', type: 'spki' }) as string;
    }
  }

  cachedKeys = {
    activeKeyId,
    privateKey,
    publicKeysPem,
  };
  return cachedKeys;
}

/**
 * Test/rotation helper to override active signing key pair in memory.
 */
export function setSigningKeysForTesting(config: SigningKeyPairConfig): void {
  cachedKeys = config;
}

export function resetSigningKeysCache(): void {
  cachedKeys = null;
}

