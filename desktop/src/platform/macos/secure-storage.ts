import { EncryptedVaultStorageAdapter, getElectronSafeStorage } from '../encrypted-vault';
import { SafeStorageBackend, SecureStorageAdapter } from '../secure-storage.types';

/**
 * macOS OS Secure Storage Adapter (Keychain via Electron safeStorage).
 * Supports both Intel x64 and Apple Silicon arm64 natively without C++ addons.
 */
export function createMacosSecureStorage(
  vaultDir: string,
  getBackend: () => SafeStorageBackend = getElectronSafeStorage
): SecureStorageAdapter {
  return new EncryptedVaultStorageAdapter({
    vaultDir,
    platform: 'darwin',
    providerName: 'macos-keychain',
    getBackend,
    validateBackendAvailability: (backend) => {
      const available = backend.isEncryptionAvailable();
      return {
        available,
        backendLabel: available ? 'keychain' : 'keychain-locked-or-denied',
        reason: available
          ? undefined
          : 'macOS Keychain access is locked or denied for BizInvoice.',
      };
    },
  });
}

