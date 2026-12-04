import crypto from 'crypto';

const keyId = process.argv[2] || 'ed25519-v1';
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');

const privPem = privateKey.export({ format: 'pem', type: 'pkcs8' }) as string;
const pubPem = publicKey.export({ format: 'pem', type: 'spki' }) as string;

console.log(`=== Generated Ed25519 Signing KeyPair (keyId: ${keyId}) ===\n`);
console.log('--- SERVER PRIVATE KEY (Keep strictly secret on licensing-server / KMS) ---');
console.log(`LICENSE_ACTIVE_KEY_ID=${keyId}`);
console.log(`LICENSE_PRIVATE_KEY_PEM="${privPem.replace(/\n/g, '\\n')}"`);
console.log('\n--- DESKTOP PUBLIC KEY (Safe to embed in desktop/src/licensing/public-keys.ts) ---');
console.log(JSON.stringify({ [keyId]: pubPem }, null, 2));

