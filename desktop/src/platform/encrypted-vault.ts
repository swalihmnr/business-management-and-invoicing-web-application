import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  SafeStorageBackend,
  SecureStorageAdapter,
  SecureStorageProviderInfo,
  SecureStorageProviderName,
  SecureStorageUnavailableError,
} from './secure-storage.types';

function validateStorageKey(key: string): string {
  const trimmed = key.trim();
  if (!/^[a-zA-Z0-9._:-]{1,128}$/.test(trimmed)) {
    throw new Error('Invalid secure storage key format');
  }
  return trimmed;
}

function getKeyFilePath(vaultDir: string, key: string): string {
  const digest = crypto.createHash('sha256').update(key, 'utf8').digest('hex');
  return path.join(vaultDir, `${digest}.enc`);
}

export function getElectronSafeStorage(): SafeStorageBackend {
  // Dynamically require electron so pure Node unit tests can inject mock backends
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const electron = require('electron');
  if (!electron?.safeStorage) {
    throw new SecureStorageUnavailableError(
      'SAFE_STORAGE_UNAVAILABLE',
      'Electron safeStorage API is unavailable outside Electron runtime'
    );
  }
  return electron.safeStorage as SafeStorageBackend;
}

export class EncryptedVaultStorageAdapter implements SecureStorageAdapter {
  constructor(
    private readonly options: {
      vaultDir: string;
      platform: NodeJS.Platform;
      providerName: SecureStorageProviderName;
      getBackend: () => SafeStorageBackend;
      validateBackendAvailability?: (backend: SafeStorageBackend) => { available: boolean; backendLabel: string; reason?: string };
    }
  ) {}

  getProviderInfo(): SecureStorageProviderInfo {
    try {
      const backend = this.options.getBackend();
      if (this.options.validateBackendAvailability) {
        const res = this.options.validateBackendAvailability(backend);
        return {
          platform: this.options.platform,
          provider: this.options.providerName,
          backend: res.backendLabel,
          available: res.available,
          reason: res.reason,
        };
      }
      const available = backend.isEncryptionAvailable();
      return {
        platform: this.options.platform,
        provider: this.options.providerName,
        backend: this.options.providerName,
        available,
        reason: available ? undefined : `${this.options.providerName} encryption is unavailable`,
      };
    } catch (err) {
      return {
        platform: this.options.platform,
        provider: this.options.providerName,
        backend: 'unavailable',
        available: false,
        reason: err instanceof Error ? err.message : 'Secure storage unavailable',
      };
    }
  }

  isAvailable(): boolean {
    return this.getProviderInfo().available;
  }

  private assertReady(): SafeStorageBackend {
    const info = this.getProviderInfo();
    if (!info.available) {
      throw new SecureStorageUnavailableError(
        `${this.options.providerName.toUpperCase().replace(/-/g, '_')}_UNAVAILABLE`,
        info.reason || `${this.options.providerName} is unavailable`
      );
    }
    return this.options.getBackend();
  }

  async set(key: string, value: string): Promise<void> {
    const validKey = validateStorageKey(key);
    const backend = this.assertReady();
    fs.mkdirSync(this.options.vaultDir, { recursive: true, mode: 0o700 });
    const encrypted = backend.encryptString(value);
    const target = getKeyFilePath(this.options.vaultDir, validKey);
    const tmp = `${target}.tmp`;
    fs.writeFileSync(tmp, encrypted, { mode: 0o600 });
    fs.renameSync(tmp, target);
  }

  async get(key: string): Promise<string | null> {
    const validKey = validateStorageKey(key);
    const target = getKeyFilePath(this.options.vaultDir, validKey);
    if (!fs.existsSync(target)) {
      return null;
    }
    const backend = this.assertReady();
    const encrypted = fs.readFileSync(target);
    try {
      return backend.decryptString(encrypted);
    } catch (err) {
      throw new SecureStorageUnavailableError(
        `${this.options.providerName.toUpperCase().replace(/-/g, '_')}_DECRYPT_FAILED`,
        err instanceof Error ? err.message : 'Failed to decrypt protected secret'
      );
    }
  }

  async delete(key: string): Promise<void> {
    const validKey = validateStorageKey(key);
    const target = getKeyFilePath(this.options.vaultDir, validKey);
    if (fs.existsSync(target)) {
      fs.unlinkSync(target);
    }
  }
}

