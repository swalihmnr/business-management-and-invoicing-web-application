/**
 * Deterministic canonical JSON serialization for Ed25519 license signing & verification.
 * Both licensing-server and desktop verifier MUST produce byte-for-byte identical output.
 */
export function canonicalizeValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => (item === undefined ? null : canonicalizeValue(item)));
  }

  const record = value as Record<string, unknown>;
  const sortedKeys = Object.keys(record).sort();
  const out: Record<string, unknown> = {};

  for (const key of sortedKeys) {
    const v = record[key];
    if (v !== undefined) {
      out[key] = canonicalizeValue(v);
    }
  }

  return out;
}

export function canonicalSerialize(value: unknown): string {
  return JSON.stringify(canonicalizeValue(value));
}

export const LICENSE_DOMAIN_PREFIX = 'BIZINVOICE_LICENSE_V1\n';

export function buildLicenseSigningBytes(payload: unknown): Buffer {
  return Buffer.from(LICENSE_DOMAIN_PREFIX + canonicalSerialize(payload), 'utf8');
}

