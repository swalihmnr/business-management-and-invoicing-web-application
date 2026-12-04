# Security Model & Controls

## 1. Cryptographic Design
- **Asymmetric Ed25519 License Signing:** The private signing key resides exclusively on `licensing-server` (via environment/KMS, never in MongoDB or Git). Desktop apps embed only public verification keys (`keyId -> PEM`) supporting seamless key rotation.
- **Canonical Serialization:** Payloads serialize recursively with lexicographically sorted keys under the domain prefix `BIZINVOICE_LICENSE_V1\n` prior to signing and verification. Tampered, unsigned, or version-mismatched payloads fail immediately.
- **Device Identity & Challenge Proof:** Each installation generates an Ed25519 device keypair. Requests to register devices, activate trials, validate, or refresh licenses require signing a single-use server challenge (`DeviceChallenge`) atomically claimed via `findOneAndUpdate`.

## 2. Platform Secure Storage
- **Windows:** Electron `safeStorage` backed by **Windows DPAPI**; fails explicitly if DPAPI is unavailable.
- **macOS:** Electron `safeStorage` backed by **macOS Keychain**; supports both Intel x64 and Apple Silicon arm64 under Hardened Runtime.
- **Linux:** Electron `safeStorage` backed by **Secret Service (`gnome_libsecret` / `kwallet`)**; explicitly rejects Electron's `basic_text` plaintext backend via `SecureStorageUnavailableError`.

## 3. Electron & IPC Hardening
- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
- Preload exposes strictly scoped APIs (`window.bizDesktop`, `window.licenseAPI`) — zero generic `fs`, `shell`, or Node primitives exposed to React.
- `ipc/license.ipc.ts` verifies sender `webContents.id`, origin (`localhost`/`127.0.0.1`), and runtime schema bounds.
- External checkout links validate `https:` protocol before invoking `shell.openExternal`; `/admin*` routes are blocked inside Electron.

## 4. Payment & Webhook Security
- All Razorpay API keys and webhook secrets stay strictly on `licensing-server`.
- Webhooks authenticate raw request bytes via `x-razorpay-signature` (`crypto.timingSafeEqual`), enforce idempotency on `WebhookEvent.providerEventId`, and verify captured payment amounts against database plan pricing.

## 5. Practical Offline Threat Model Limitations (Honest Disclosure)
- Offline clock-rollback detection combines an OS-vault encrypted high-water timestamp, a backup marker, monotonic `os.uptime()`, and `issuedAt` lower bounds, healing automatically on online server sync.
- As with any software running locally on a customer-controlled operating system, offline checks provide practical tamper resistance rather than absolute mathematical impossibility against a determined attacker with local root/debugger access; high-trust subscription rules (billing, webhooks, trial eligibility, revocation, and invoice plan pricing) are always enforced server-side.

