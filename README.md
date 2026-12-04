# BizInvoice — Local-First Business Management & Commercial Licensing Platform

BizInvoice is a **local-first** cross-platform desktop & web invoicing, inventory, customer, and accounting system backed by PostgreSQL 17 locally and an independent MongoDB Atlas + Ed25519 licensing & subscription control plane.

## Monorepo Packages

| Package | Description |
|---|---|
| [`frontend/`](frontend/package.json) | React 19 + TypeScript + Vite application (Sales, Invoices, Customers, Products, Reports, Subscription UI) |
| [`backend/`](backend/package.json) | Local Node.js + Express + Prisma API (`:5000`) connected to local PostgreSQL 17 (`.local_db/:5433`) with Ed25519 entitlement checks |
| [`desktop/`](desktop/package.json) | Electron wrapper & cross-platform installers (Windows EXE, Linux AppImage/DEB, macOS x64/arm64/Universal DMG) with DPAPI/Secret Service/Keychain storage |
| [`agent/`](agent/package.json) | Standalone Remote Backup Agent (`:7731`) for AES-256-GCM `pg_dump` backups, Tailscale P2P restore, and optional Google Drive archiving |
| [`licensing-server/`](licensing-server/package.json) | Independent Express + Mongoose modular monolith for MongoDB Atlas licensing, Ed25519 signing, trials, and Razorpay webhooks |
| [`admin-portal/`](admin-portal/package.json) | Standalone web-only Vendor Licensing Admin Dashboard (never bundled into desktop installers) |

## Documentation Index

- Architecture & Data Boundaries: [`ARCHITECTURE.md`](ARCHITECTURE.md)
- Licensing, Trials, Offline Lease & Payment Flows: [`LICENSING_FLOW.md`](LICENSING_FLOW.md)
- Database Schemas (Local PostgreSQL vs. MongoDB Atlas): [`DATABASE_SCHEMA.md`](DATABASE_SCHEMA.md)
- Licensing REST API Reference: [`API_DOCUMENTATION.md`](API_DOCUMENTATION.md)
- Security & Threat Model: [`SECURITY.md`](SECURITY.md)
- Production Deployment (VPS, Nginx, Atlas, Backups): [`DEPLOYMENT.md`](DEPLOYMENT.md)
- Platform Build Guides: [`WINDOWS_BUILD.md`](WINDOWS_BUILD.md) | [`LINUX_BUILD.md`](LINUX_BUILD.md) | [`MACOS_BUILD.md`](MACOS_BUILD.md)
- Testing Matrix: [`TESTING.md`](TESTING.md)
- Environment Setup Overview: [`.env.example`](.env.example)

## Quick Local Start

```bash
# 1. Start local PostgreSQL 17 cluster & local backend + frontend
npm run db:start
cd backend && npm install && npx prisma db push && npm run dev
cd frontend && npm install && npm run dev

# 2. Optional: Start independent licensing server & vendor admin portal
cd licensing-server && cp .env.example .env && npm install && npm run dev
cd admin-portal && npm install && npm run dev
```
