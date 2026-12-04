# Database Schema Documentation

BizInvoice strictly separates **Local Business Data (PostgreSQL 17)** from **Remote Licensing Metadata (MongoDB Atlas)**.

---

## Part 1: Local Business Database (PostgreSQL 17 + Prisma)

Source: [`backend/prisma/schema.prisma`](backend/prisma/schema.prisma)

| Table | Purpose | Key Relations |
|---|---|---|
| `users` | Local business staff & admin login accounts | `1:1 businesses`, `1:N refresh_tokens` |
| `refresh_tokens` | Local backend session rotation | `N:1 users` |
| `businesses` | Company profile, tax profile, bank details, atomic `invoice_counter` | `1:N customers, products, categories, invoices, payments` |
| `customers` | Customer & supplier directory | `1:N invoices` |
| `categories` | Product categories | `1:N products` |
| `products` | SKU catalog, selling/purchase price, tax rate, stock quantity | `N:1 categories` |
| `invoices` | Invoices, Quotations, Proforma Invoices, Credit Notes | `1:N invoice_items, payments` |
| `invoice_items` | Line items & cost snapshots | `N:1 invoices, products?` |
| `payments` | Cash/UPI/Card/Bank receipts | `N:1 invoices, businesses` |
| `inventory_transactions` | Stock adjustment audit trail | `N:1 products, users` |
| `audit_logs` | Local business event audit log | `N:1 users?, businesses?` |

> **Data Retention Guarantee:** Expiring a trial or subscription never deletes any PostgreSQL records. Users retain read, export, and backup/restore access.

---

## Part 2: Remote Licensing Database (MongoDB Atlas + Mongoose)

Source: [`licensing-server/src/models/`](licensing-server/src/models/index.ts)

| Collection | Key Fields & Constraints |
|---|---|
| `customers` | `name`, `email` (`unique`, lowercase), `passwordHash` (`select: false`), `emailVerified`, `accountStatus` (`pending_verification \| active \| suspended \| deleted`), `role` (`customer \| admin \| super_admin`) |
| `refresh_sessions` | `customerId`, `familyId`, `jti` (`unique`), `tokenHash` (`unique`), `expiresAt` (TTL auto-cleanup), `revokedAt`, `replacedByJti` |
| `plans` | `code` (`unique`: `trial \| basic \| pro \| business`), `name`, `monthlyPrice`, `annualPrice`, `currency`, `billingInterval`, `features` (`maxInvoices`, `advancedReports`, `customTemplates`, `multipleUsers`, `maxDevices`), `isActive`, `version` |
| `trials` | `customerId` (`unique`), `status` (`active \| expired \| converted \| revoked`), `startedAt`, `expiresAt`, `activationDeviceId`, `installationIdHash`, `eligibilityStatus`, `durationDays` |
| `subscriptions` | `customerId`, `planId`, `status` (`trialing \| active \| past_due \| expired \| cancelled \| suspended`), `startsAt`, `paidThroughAt`, `nextBillingAt`, `cancelledAt`, `autoRenew`, `paymentProvider`, `providerSubscriptionId` (`unique sparse`), `graceEndsAt` |
| `devices` | `customerId`, `deviceId` (compound `unique` with `customerId`), `devicePublicKey` (`unique`), `installationIdHash`, `platform` (`win32 \| linux \| darwin`), `architecture` (`x64 \| arm64 \| ia32`), `applicationVersion`, `status` (`active \| deactivated \| revoked`) |
| `licenses` | `licenseId` (`unique`), `customerId`, `deviceId`, `subscriptionId`, `planId`, `licenseVersion`, `issuedAt`, `expiresAt`, `offlineUntil`, `keyId`, `revocationStatus` (`active \| revoked \| superseded`). **Never stores Ed25519 private keys.** |
| `payments` | `customerId`, `subscriptionId`, `provider`, `providerPaymentId` (`unique` with `provider`), `providerSubscriptionId`, `amount`, `currency`, `status` (`created \| authorized \| captured \| failed \| refunded`), `paidAt`, `refundedAt` |
| `webhook_events` | `provider`, `providerEventId` (`unique` with `provider`), `eventType`, `processingStatus` (`received \| processed \| failed \| ignored`), `receivedAt`, `processedAt` |
| `audit_logs` | `administratorId`, `customerId`, `action`, `entityType`, `entityId`, `reason`, `metadata`, `correlationId`, `ipAddress`, `createdAt` |
| `licensing_settings` | Singleton `key: 'global'` storing admin-configurable `defaultTrialDays`, `defaultMaxDevices`, `maxTrialsPerInstallation`, `maxOfflineLeaseDays`, `onlineRevalidationHours` |
| `device_challenges` | Single-use 5-minute TTL challenges (`challengeId`, `customerId`, `deviceId`, `nonce`, `purpose`, `usedAt`, `expiresAt`) |

