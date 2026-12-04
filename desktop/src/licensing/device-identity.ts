import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { SecureStorageAdapter } from './secure-storage';

const DEVICE_PRIVATE_KEY_STORAGE_KEY = 'bizinvoice.device.ed25519.private_pem';

export interface DeviceIdentityPublic {
  installationId: string;
  deviceId: string;
  devicePublicKey: string; // Base64 SPKI DER Ed25519
}

export class DeviceIdentityManager {
  private readonly metaPath: string;
  private cachedPublic: DeviceIdentityPublic | null = null;

  constructor(
    private readonly licenseDir: string,
    private readonly secureStorage: SecureStorageAdapter
  ) {
    this.metaPath = path.join(licenseDir, 'device-identity.json');
  }

  /**
   * Load existing cryptographic device identity or initialize a new one.
   * Private key is ALWAYS stored in OS-protected secureStorage; metadata holds only IDs & public key.
   */
  async getOrCreateIdentity(): Promise<DeviceIdentityPublic> {
    if (this.cachedPublic) {
      return this.cachedPublic;
    }

    fs.mkdirSync(this.licenseDir, { recursive: true, mode: 0o700 });

    if (fs.existsSync(this.metaPath)) {
      const parsed = JSON.parse(fs.readFileSync(this.metaPath, 'utf8')) as Partial<DeviceIdentityPublic>;
      const existingPrivPem = await this.secureStorage.get(DEVICE_PRIVATE_KEY_STORAGE_KEY);

      if (parsed.installationId && parsed.deviceId && parsed.devicePublicKey && existingPrivPem) {
        this.cachedPublic = {
          installationId: parsed.installationId,
          deviceId: parsed.deviceId,
          devicePublicKey: parsed.devicePublicKey,
        };
        return this.cachedPublic;
      }
    }

    // Preserve installationId if file already existed so reinstall/regeneration doesn't silently reset install identity
    let installationId: string = crypto.randomUUID();
    if (fs.existsSync(this.metaPath)) {
      try {
        const old = JSON.parse(fs.readFileSync(this.metaPath, 'utf8')) as Partial<DeviceIdentityPublic>;
        if (old.installationId) installationId = old.installationId;
      } catch {
        // ignore corrupt file
      }
    }

    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const privatePem = privateKey.export({ format: 'pem', type: 'pkcs8' }) as string;
    const publicBase64 = (publicKey.export({ format: 'der', type: 'spki' }) as Buffer).toString('base64');

    // Protect private key in OS secure storage BEFORE writing metadata file
    await this.secureStorage.set(DEVICE_PRIVATE_KEY_STORAGE_KEY, privatePem);

    const identity: DeviceIdentityPublic = {
      installationId,
      deviceId: `dev_${crypto.randomUUID()}`,
      devicePublicKey: publicBase64,
    };

    const tmp = `${this.metaPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(identity, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.metaPath);

    this.cachedPublic = identity;
    return identity;
  }

  async signChallenge(challenge: {
    challengeId: string;
    deviceId: string;
    nonce: string;
    purpose: 'register' | 'deactivate' | 'refresh' | 'trial';
  }): Promise<string> {
    const privatePem = await this.secureStorage.get(DEVICE_PRIVATE_KEY_STORAGE_KEY);
    if (!privatePem) {
      throw new Error('Device private key is missing from OS secure storage');
    }

    const privateKey = crypto.createPrivateKey({ key: privatePem, format: 'pem' });
    const message = `bizinvoice-device-proof:v1:${challenge.challengeId}:${challenge.deviceId}:${challenge.nonce}:${challenge.purpose}`;
    const sig = crypto.sign(null, Buffer.from(message, 'utf8'), privateKey);
    return sig.toString('base64');
  }
}
