import crypto from 'crypto';
import fs from 'fs';
import { logger } from '../logger';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16;
const AUTH_TAG_LENGTH = 16;
const SALT_LENGTH = 32;
const KEY_LENGTH = 32; // 256 bits

/**
 * Derive a 256-bit encryption key from a device shared secret using HKDF.
 */
function deriveKey(sharedSecret: string, salt: Buffer): Buffer {
  // HKDF-like derivation using PBKDF2
  return crypto.pbkdf2Sync(sharedSecret, salt, 100_000, KEY_LENGTH, 'sha256');
}

/**
 * Encrypt a file in place → writes an encrypted version to outputPath.
 * Format: [4-byte magic][32-byte salt][16-byte IV][N-byte ciphertext][16-byte auth tag]
 */
export async function encryptFile(inputPath: string, outputPath: string, sharedSecret: string): Promise<string> {
  const MAGIC = Buffer.from('BKUP'); // 4 bytes magic header

  const salt = crypto.randomBytes(SALT_LENGTH);
  const iv = crypto.randomBytes(IV_LENGTH);
  const key = deriveKey(sharedSecret, salt);

  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

  const input = fs.createReadStream(inputPath);
  const output = fs.createWriteStream(outputPath);

  // Write header: magic + salt + iv
  output.write(MAGIC);
  output.write(salt);
  output.write(iv);

  return new Promise<string>((resolve, reject) => {
    input.on('error', reject);
    cipher.on('error', reject);
    output.on('error', reject);

    input.pipe(cipher).pipe(output);

    output.on('finish', () => {
      // Append the GCM auth tag
      const authTag = cipher.getAuthTag();
      fs.appendFileSync(outputPath, authTag);
      logger.debug({ outputPath }, 'File encrypted successfully');
      resolve(outputPath);
    });
  });
}

/**
 * Decrypt a previously encrypted file.
 * Returns the path to the decrypted output file.
 */
export async function decryptFile(inputPath: string, outputPath: string, sharedSecret: string): Promise<string> {
  const MAGIC = Buffer.from('BKUP');
  const HEADER_SIZE = 4 + SALT_LENGTH + IV_LENGTH; // magic + salt + iv

  const inputBuffer = fs.readFileSync(inputPath);

  // Validate magic
  const magic = inputBuffer.subarray(0, 4);
  if (!magic.equals(MAGIC)) {
    throw new Error('Invalid backup file: magic header mismatch. File may be corrupt or not an agent backup.');
  }

  const salt = inputBuffer.subarray(4, 4 + SALT_LENGTH);
  const iv = inputBuffer.subarray(4 + SALT_LENGTH, HEADER_SIZE);

  // Last 16 bytes are the auth tag
  const authTag = inputBuffer.subarray(inputBuffer.length - AUTH_TAG_LENGTH);
  const ciphertext = inputBuffer.subarray(HEADER_SIZE, inputBuffer.length - AUTH_TAG_LENGTH);

  const key = deriveKey(sharedSecret, salt);
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  try {
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    fs.mkdirSync(require('path').dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, decrypted);
    logger.debug({ outputPath }, 'File decrypted successfully');
    return outputPath;
  } catch (err) {
    throw new Error('Decryption failed: incorrect key or corrupt file. Verify the device is properly paired.');
  }
}

/**
 * Compute SHA-256 checksum of a file (hex string).
 */
export function fileChecksum(filePath: string): string {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

/**
 * Generate a cryptographically random device token (256 bits, hex).
 */
export function generateDeviceToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Generate a human-readable pairing code (8 uppercase alphanumeric characters).
 */
export function generatePairingCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // No I, O, 0, 1 to avoid confusion
  let code = '';
  const bytes = crypto.randomBytes(8);
  for (let i = 0; i < 8; i++) {
    code += chars[bytes[i]! % chars.length];
  }
  return code;
}

/**
 * Generate a shared encryption key for a device pair (256 bits, hex).
 */
export function generateSharedKey(): string {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * HMAC-SHA256 of data using the master secret.
 */
export function hmacSign(data: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(data).digest('hex');
}

/**
 * Constant-time comparison to prevent timing attacks.
 */
export function safeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

