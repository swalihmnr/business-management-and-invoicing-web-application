# Licensing & Subscription Flow

## 1. Initial Device Identity & Online Trial Activation

1. On startup, [`DeviceIdentityManager`](desktop/src/licensing/device-identity.ts) ensures a persistent `installationId` and Ed25519 device keypair exist.
   - The **private key** is stored exclusively in OS secure storage (`Windows DPAPI`, `Linux Secret Service`, `macOS Keychain`).
   - Only non-secret IDs and the Base64 SPKI `devicePublicKey` sit on disk (`device-identity.json`).
2. User creates/signs into a licensing account (`POST /api/auth/register` or `/login`) and completes email verification (`POST /api/auth/verify-email`).
3. User clicks **Activate 7-Day Free Trial**:
   - Desktop fetches public keys (`GET /api/licensing/keys`), requests a single-use nonce (`POST /api/licensing/device/challenge`), and signs `bizinvoice-device-proof:v1:<challengeId>:<deviceId>:<nonce>:trial` with the device private key.
   - `licensing-server` checks email verification, existing trial history, `installationIdHash` limits, and `devicePublicKey` uniqueness.
   - Server computes `startedAt` and `expiresAt` (`startedAt + defaultTrialDays`) using server time, registers `Device`, `Trial`, and `Subscription` (`trialing`) inside a MongoDB transaction, and signs a canonical `BIZINVOICE_LICENSE_V1` payload using its server-side Ed25519 private key.
4. Desktop verifies the Ed25519 signature and caches `license.signed.json`.

## 2. Offline Verification, 24h Sync & Clock Guard

- **Startup Verification:** `DesktopLicenseManager.initialize()` validates `license.signed.json` against embedded + cached public keys (`keyId` rotation aware), confirms `deviceId` matches, checks `offlineUntil <= expiresAt`, and consults `ClockRollbackGuard`.
- **Background Synchronization:** Every 15 minutes Electron checks if `lastValidatedAt` is older than **24 hours** or `offlineUntil` is within 5 days of expiring. If reachable, it runs challenge-proof validation (`POST /api/licensing/validate`) and refreshes `offlineUntil` (`POST /api/licensing/refresh`, capped at `paidThroughAt`, max 7 days).
- **Network Outages:** Server `5xx` or connectivity errors set `networkStatus = 'offline' | 'server_unreachable'` without interrupting a valid offline license within `offlineUntil` and `expiresAt`.
- **Revocation:** If online validation reports `revoked` or `deactivated`, the cached license is deleted and its `licenseId` is recorded in the encrypted `revokedLicenseIds` tombstone list inside OS secure storage.

## 3. Razorpay Subscription Checkout & Webhook Lifecycle

1. User clicks **Upgrade** -> Desktop calls `POST /api/subscriptions/checkout` (server determines authoritative price from `Plan`, never from client input) and opens Razorpay's HTTPS hosted link in the system browser.
2. Payment succeeds -> Razorpay sends a webhook to `POST /api/payments/webhook`.
3. `licensing-server` verifies `x-razorpay-signature` over `req.rawBody` via `crypto.timingSafeEqual`, deduplicates via `WebhookEvent.providerEventId`, reconciles payment amount, updates `Subscription` & `Payment` transactionally, and issues fresh signed licenses.
4. On cancellation, `autoRenew` becomes `false` while `status: 'cancelled'` preserves paid access strictly until `paidThroughAt`.
5. Refunds / chargebacks / halted subscriptions move `Subscription` to `suspended` and mark bound `License` records `revoked`.

