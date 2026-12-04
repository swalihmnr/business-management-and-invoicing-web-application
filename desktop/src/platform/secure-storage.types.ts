export type SecureStorageProviderName = 'windows-dpapi' | 'linux-secret-service' | 'macos-keychain';

export interface SecureStorageProviderInfo {
  platform: NodeJS.Platform;
  provider: SecureStorageProviderName;
  backend: string;
  available: boolean;
  reason?: string;
}

export class SecureStorageUnavailableError extends Error {
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'SecureStorageUnavailableError';
  }
}

export interface SecureStorageAdapter {
  set(key: string, value: string): Promise<void>;
  get(key: string): Promise<string | null>;
  delete(key: string): Promise<void>;
  isAvailable(): boolean;
  getProviderInfo(): SecureStorageProviderInfo;
}

export interface SafeStorageBackend {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
  getSelectedStorageBackend?: () => string;
}

