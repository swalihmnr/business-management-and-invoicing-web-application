# Linux Build & Distribution Guide (x64)

## 1. Targets & Supported Distributions
- **Architecture:** `x64`
- **Formats:** `AppImage` and `.deb` (`Ubuntu 22.04+`, `Debian 12+`, `Fedora Workstation` with Secret Service)
- **Packaging Dependencies (`deb.depends`):** `libsecret-1-0`, `gnome-keyring`

## 2. Secret Service / GNOME Keyring Behavior
- Implemented in [`desktop/src/platform/linux/secure-storage.ts`](desktop/src/platform/linux/secure-storage.ts).
- Validates `safeStorage.getSelectedStorageBackend()` and **only accepts** `gnome_libsecret`, `kwallet`, `kwallet5`, or `kwallet6`.
- Electron's `'basic_text'` backend is **explicitly rejected** (`LINUX_SECRET_SERVICE_UNAVAILABLE`) so Ed25519 device private keys and OAuth/JWT tokens are never silently saved with hardcoded/plaintext encryption.
- **Minimal window managers / headless sessions:** Install and unlock `gnome-keyring` / `dbus-user-session` (e.g., `sudo apt install gnome-keyring libsecret-1-0`) before starting BizInvoice.

## 3. Data Preservation & Local Paths
- Licensing & vault data: `$XDG_CONFIG_HOME/BizInvoice/` (typically `~/.config/BizInvoice/`)
- Backup Agent data: `~/.bizinvoice-agent` (or `$XDG_DATA_HOME/bizinvoice-agent`)
- Removing the `.deb` or replacing the `AppImage` never deletes user home directories (`~/.config/BizInvoice/`, `.local_db/`, or `~/.bizinvoice-agent/`).

## 4. Building & Checksum Verification
```bash
cd desktop
npm ci
npm run dist:linux
```
Outputs in `desktop/release/`:
- `BizInvoice-<version>-linux-x86_64.AppImage`
- `BizInvoice-<version>-linux-amd64.deb`
- `SHA256SUMS.txt`

Verify integrity:
```bash
cd desktop/release && sha256sum -c SHA256SUMS.txt
```

