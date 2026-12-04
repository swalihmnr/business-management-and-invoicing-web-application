import { EncryptedVaultStorageAdapter, getElectronSafeStorage } from '../encrypted-vault';
import { SafeStorageBackend, SecureStorageAdapter } from '../secure-storage.types';

/**
 * Windows OS Secure Storage Adapter (Windows DPAPI via Electron safeStorage).
 * Fails explicitly if DPAPI is unavailable — never stores secrets in plaintext.
 */
export function createWindowsSecureStorage(
  vaultDir: string,
  getBackend: () => SafeStorageBackend = getElectronSafeStorage
): SecureStorageAdapter {
  return new EncryptedVaultStorageAdapter({
    vaultDir,
    platform: 'win32',
    providerName: 'windows-dpapi',
    getBackend,
    validateBackendAvailability: (backend) => {
      const available = backend.isEncryptionAvailable();
      return {
        available,
        backendLabel: available ? 'dpapi' : 'dpapi-unavailable',
        reason: available
          ? undefined
          : 'Windows DPAPI credential protection is unavailable on this session.',
      };
    },
  });
}

