import { EncryptedVaultStorageAdapter, getElectronSafeStorage } from '../encrypted-vault';
import { SafeStorageBackend, SecureStorageAdapter } from '../secure-storage.types';

const ALLOWED_LINUX_BACKENDS = new Set(['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6']);

/**
 * Linux OS Secure Storage Adapter (Secret Service / GNOME Keyring / KWallet).
 * Rejects Electron's 'basic_text' fallback so secrets are NEVER downgraded to plaintext.
 */
export function createLinuxSecureStorage(
  vaultDir: string,
  getBackend: () => SafeStorageBackend = getElectronSafeStorage
): SecureStorageAdapter {
  return new EncryptedVaultStorageAdapter({
    vaultDir,
    platform: 'linux',
    providerName: 'linux-secret-service',
    getBackend,
    validateBackendAvailability: (backend) => {
      const selected = backend.getSelectedStorageBackend?.() ?? 'unknown';
      const available = backend.isEncryptionAvailable();

      if (!available || selected === 'basic_text' || (selected !== 'unknown' && !ALLOWED_LINUX_BACKENDS.has(selected))) {
        return {
          available: false,
          backendLabel: selected,
          reason:
            'Linux Secret Service (gnome-keyring / KWallet) is unavailable. Refusing plaintext fallback; ensure a desktop keyring service is installed and unlocked.',
        };
      }

      return {
        available: true,
        backendLabel: selected,
      };
    },
  });
}

