# Windows Build & Distribution Guide (Windows 10 / 11 x64)

## 1. Targets & Architecture
- **OS:** Windows 10 & Windows 11 (`x64`)
- **Packages (`desktop/electron-builder.yml`):**
  - NSIS Installer (`BizInvoice-<version>-win-x64.exe`, interactive directory choice, `deleteAppDataOnUninstall: false`)
  - Portable EXE (`BizInvoice-<version>-win-x64.exe` portable target)

## 2. Secure Credential Storage
- Uses **Windows DPAPI** via Electron `safeStorage` ([`desktop/src/platform/windows/secure-storage.ts`](desktop/src/platform/windows/secure-storage.ts)).
- Device private keys and licensing tokens are encrypted with the current Windows user's DPAPI master key and stored in `%APPDATA%\BizInvoice\secure-vault\`.
- If DPAPI is unavailable (`safeStorage.isEncryptionAvailable() === false`), the app raises `WINDOWS_DPAPI_UNAVAILABLE` and never falls back to plaintext.

## 3. Data Preservation Across Updates & Uninstallation
- NSIS is configured with `deleteAppDataOnUninstall: false`.
- Business PostgreSQL data, agent backups (`%LOCALAPPDATA%\BizInvoice\agent\`), device identity (`%APPDATA%\BizInvoice\licensing\`), and vault keys survive application updates and uninstallation.

## 4. Building & Authenticode Code Signing
Build on Windows 10/11 or the `windows-latest` GitHub Actions runner:
```powershell
cd desktop
npm ci
$env:BIZINVOICE_LICENSE_PUBLIC_KEYS_JSON='{"ed25519-v1":"-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----"}'
npm run dist:win
```
For Authenticode signing, set CI secrets:
- `CSC_LINK`: Base64 `.pfx`/`.p12` EV or OV code-signing certificate
- `CSC_KEY_PASSWORD`: Certificate password
- `verifyUpdateCodeSignature: true` is enabled in `electron-builder.yml`.

Checksums are written automatically to `desktop/release/SHA256SUMS.txt`.
> *Note: Native Windows GUI runtime execution should be validated directly on Windows 10/11 or via the `windows-latest` CI runner before public release.*

