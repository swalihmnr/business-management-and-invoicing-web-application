# BizInvoice Architecture

BizInvoice uses a **hybrid local-first architecture**: customer financial records remain strictly local in PostgreSQL 17, while commercial licensing, trials, device identities, and Razorpay subscriptions run on an independent Node.js + Express + MongoDB Atlas modular monolith (`licensing-server/`).

## System Diagram

```mermaid
flowchart TB
  subgraph CustomerDevice["Customer Machine (Windows / Linux / macOS)"]
    Electron["Electron Main Process (desktop/)<br/>- PlatformManager (DPAPI / Secret Service / Keychain)<br/>- DesktopLicenseManager (Ed25519 Verifier + ClockRollbackGuard)<br/>- Validated IPC (window.licenseAPI)"]
    React["React 19 Frontend (frontend/)<br/>Sales, Invoices, Customers, Products,<br/>Reports, SubscriptionPage"]
    LocalAPI["Local Node.js Backend (backend/:5000)<br/>- Ed25519 Signature Verification<br/>- Atomic Prisma Invoice Limits (SELECT FOR UPDATE)"]
    LocalDB[("Local PostgreSQL 17 (.local_db/:5433)<br/>Invoices, Items, Customers, Products, Payments")]
    BackupAgent["Remote Backup Agent (agent/:7731)<br/>AES-256-GCM pg_dump + Tailscale + Google Drive"]

    Electron -->|HTTP :5173 + IPC| React
    Electron -->|spawns with LICENSE_DIR| LocalAPI
    React -->|HTTP + JWT| LocalAPI --> LocalDB
    React -->|HTTP :7731| BackupAgent --> LocalDB
  end

  subgraph VendorCloud["Vendor Licensing Infrastructure"]
    LicServer["licensing-server/ (Express + TypeScript Modular Monolith)<br/>- Ed25519 Private Signing Key<br/>- Trial Eligibility, Devices, Subscriptions, Razorpay Webhooks"]
    Atlas[("MongoDB Atlas (bizinvoice_licensing)<br/>Customers, Plans, Trials, Subscriptions,<br/>Devices, Licenses, Payments, WebhookEvents, AuditLogs")]
    Razorpay["Razorpay Subscriptions & Webhooks"]
    AdminWeb["Web-Only Vendor Admin Portal (admin-portal/)<br/>Never packaged in Electron installers"]

    LicServer --> Atlas
    Razorpay -->|HTTPS Raw-Body HMAC Webhook| LicServer
    AdminWeb -->|HTTPS + Admin RBAC| LicServer
  end

  Electron <-->|"HTTPS (Auth, Challenge-Proof, Trial, Refresh, Checkout)"| LicServer
```

## Architectural Guarantees

1. **Zero Business Data in Cloud:** No invoices, line items, customer contacts, tax IDs, or PDFs are transmitted to `licensing-server` or stored in MongoDB Atlas.
2. **One Cross-Platform Codebase:** `frontend/`, `backend/`, `agent/`, and `desktop/` share a single codebase across Windows (`win32`), Linux (`linux`), and macOS (`darwin` Intel `x64` & Apple Silicon `arm64`), isolating OS differences behind [`desktop/src/platform/`](desktop/src/platform/platform-manager.ts).
3. **Trusted Local Enforcement:** Even in offline desktop mode, `backend/` verifies the Ed25519 signature of `license.signed.json` and enforces `maxInvoices` atomically inside a PostgreSQL transaction.
4. **Admin Isolation:** Vendor licensing management lives exclusively in [`admin-portal/`](admin-portal/package.json) and `licensing-server/src/modules/admin/` — excluded from customer desktop installers.

