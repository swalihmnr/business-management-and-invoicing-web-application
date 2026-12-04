# Changelog

## [Unreleased] — Commercial Cross-Platform Licensing & Subscription System
### Added
- **`licensing-server/`:** Independent Express + TypeScript + Mongoose modular monolith for MongoDB Atlas with 12 schemas (`Customer`, `RefreshSession`, `Plan`, `Trial`, `Subscription`, `Device`, `License`, `Payment`, `WebhookEvent`, `AuditLog`, `LicensingSettings`, `DeviceChallenge`).
- **Cryptographic Engine:** Canonical JSON (`BIZINVOICE_LICENSE_V1\n`), Ed25519 asymmetric signing with key rotation (`keyId`), single-use device challenge proofs, and desktop offline verifier (`desktop/src/licensing/license-verifier.ts`).
- **OS Secure Storage & Offline Licensing:** Windows DPAPI, Linux Secret Service (refusing plaintext `basic_text`), and macOS Keychain adapters, persistent `DeviceIdentityManager`, multi-signal `ClockRollbackGuard`, 24-hour sync loop, and revocation tombstones.
- **Trusted Entitlements & UI:** Atomic `SELECT ... FOR UPDATE` invoice-limit enforcement in `backend/`, feature gating (`advancedReports`, `customTemplates`, `multipleUsers`), `SubscriptionPage.tsx`, and live titlebar badge in `AppLayout.tsx`.
- **Razorpay Integration:** Authoritative plan checkout (`POST /api/subscriptions/checkout`), raw-body HMAC webhook verification (`POST /api/payments/webhook`), idempotent replay handling, renewals, non-destructive cancellations, and refund/chargeback license revocation.
- **Web-Only Vendor Admin Portal (`admin-portal/`):** Isolated web dashboard & RBAC-protected `/api/admin/*` APIs for customers, plans, trials, devices, licenses, subscriptions, payments, and audit logs.
- **Packaging & Docs:** macOS entitlements/notarization hook, Linux `.deb` Secret Service dependencies, Windows non-destructive NSIS settings, `SHA256SUMS.txt` generator, updated GitHub Actions CI matrix, and full architecture/build/deployment documentation.

