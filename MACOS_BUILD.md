# macOS Build, Signing & Notarization Guide (Intel x64 & Apple Silicon arm64)

## 1. First-Class macOS Architecture Support
- **Intel:** `x64` (`dmg` + `zip` for auto-updates)
- **Apple Silicon:** `arm64` (`dmg` + `zip`)
- **Universal:** `universal` (`dmg` combining x64 + arm64 binaries)
- No native C++ `node-gyp` licensing addons are used, ensuring universal compatibility across Intel and Apple Silicon.

> **Important:** macOS builds MUST be compiled, code-signed, and notarized on a genuine macOS host or GitHub Actions `macos-latest` runner. Linux/Windows machines cannot validly sign and notarize macOS `.app`/`.dmg` releases.

## 2. Hardened Runtime & Keychain Integration
- **Entitlements:** [`desktop/build/entitlements.mac.plist`](desktop/build/entitlements.mac.plist) enables Electron JIT/V8 runtime entitlements alongside `com.apple.security.network.client` and `user-selected.read-write`, with `hardenedRuntime: true`.
- **macOS Keychain:** [`desktop/src/platform/macos/secure-storage.ts`](desktop/src/platform/macos/secure-storage.ts) protects device private keys and licensing tokens via macOS Keychain (`safeStorage`), reporting clear errors (`MACOS_KEYCHAIN_UNAVAILABLE`) if Keychain access is locked or denied.
- **Data Preservation:** Licensing state lives in `~/Library/Application Support/BizInvoice/`, backup agent files in `~/Library/Application Support/BizInvoice/agent/`, and logs in `~/Library/Logs/BizInvoice/`. Dragging a new `.app` into `/Applications` preserves all user data.

## 3. Apple Developer ID Signing & Notarization Requirements
Configure these environment variables (via CI secrets — never commit certificates or credentials to Git):
- `CSC_LINK`: Base64-exported **Developer ID Application** `.p12` certificate
- `CSC_KEY_PASSWORD`: `.p12` certificate passphrase
- `APPLE_ID`: Apple Developer account email
- `APPLE_APP_SPECIFIC_PASSWORD`: App-specific password generated at appleid.apple.com
- `APPLE_TEAM_ID`: 10-character Apple Developer Team ID
- `REQUIRE_NOTARIZATION=true` (optional strict mode in CI)

[`desktop/scripts/notarize.js`](desktop/scripts/notarize.js) runs automatically during `afterSign`, submits via `xcrun notarytool submit --wait`, and staples the ticket (`xcrun stapler staple`) so Gatekeeper verifies the app seamlessly without asking users to bypass macOS security protections.

## 4. Building on macOS
```bash
cd desktop
npm ci
npm run dist:mac            # x64 + arm64 + universal DMG & ZIP + SHA256SUMS.txt
```

