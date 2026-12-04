# Licensing Server REST API Documentation

Base URL: `/api` (Production: `https://licensing.yourdomain.com/api`)  
Every response includes an `X-Correlation-ID` header and structured JSON `{ success, message, data?, code?, details? }`.

---

## Health & Discovery
- `GET /api/health` — Returns service uptime and MongoDB Atlas connection state.
- `GET /api/plans` — Lists active commercial plans and feature limits.
- `GET /api/licensing/keys` — Returns active/rotated Ed25519 **public** verification keys keyed by `keyId`.

## Authentication (`/api/auth`)
- `POST /api/auth/register` — Registers a customer account (returns JWT access + refresh tokens, dispatches email verification token).
- `POST /api/auth/login` — Authenticates customer/admin credentials.
- `POST /api/auth/verify-email` — Verifies `{ email, token }` and activates `accountStatus`.
- `POST /api/auth/resend-verification` *(Bearer)* — Issues a fresh email verification token.
- `POST /api/auth/refresh` — Rotates refresh token with token-family reuse detection.
- `POST /api/auth/logout` *(Bearer)* — Revokes current refresh session.

## Customer Profile (`/api/customers`)
- `GET /api/customers/me` *(Bearer)* — Returns sanitized licensing customer profile.
- `PATCH /api/customers/me` *(Bearer)* — Updates profile `name`.

## Devices & Trials (`/api/licensing`)
- `POST /api/licensing/device/challenge` *(Bearer + Verified Email)* — Issues a 5-minute single-use nonce `{ deviceId, purpose }`.
- `POST /api/licensing/device/register` *(Bearer + Verified Email)* — Registers or updates a device after verifying Ed25519 challenge signature and device limit.
- `POST /api/licensing/device/deactivate` *(Bearer + Verified Email)* — Deactivates a device and revokes licenses bound to it.
- `POST /api/licensing/trial/activate` *(Bearer + Verified Email)* — Activates 7-day online trial (with device proof + abuse checks) and returns a signed `BIZINVOICE_LICENSE_V1` license.
- `GET /api/licensing/trial/status` *(Bearer)* — Returns server-evaluated trial status and remaining days.
- `POST /api/licensing/validate` *(Bearer + Verified Email)* — Validates device proof, subscription status, and revocation status online.
- `POST /api/licensing/refresh` *(Bearer + Verified Email)* — Issues a fresh signed license extending `offlineUntil` (capped at `paidThroughAt`).

## Subscriptions & Payments
- `GET /api/subscriptions/me` *(Bearer)* — Current subscription, plan, effective entitlements, and history.
- `POST /api/subscriptions/checkout` *(Bearer)* — Creates a Razorpay subscription checkout link (`planCode`, `billingInterval`, optional `deviceId`).
- `POST /api/subscriptions/cancel` *(Bearer)* — Disables auto-renewal (syncs `cancel_at_cycle_end` with Razorpay) while preserving paid access until `paidThroughAt`.
- `POST /api/payments/webhook` *(HMAC `x-razorpay-signature`)* — Raw-body verified Razorpay webhook processor with strict event-ID idempotency.

## Admin Control Plane (`/api/admin`, Requires `role: admin | super_admin`)
- `GET /api/admin/overview` — KPIs, MRR, and OS/architecture breakdown.
- `GET /api/admin/customers`, `GET /api/admin/customers/:id`, `PATCH /api/admin/customers/:id/status`
- `GET /api/admin/plans`, `POST /api/admin/plans`, `PATCH /api/admin/plans/:id`
- `GET /api/admin/trials`, `PATCH /api/admin/trials/:id/extend`, `POST /api/admin/trials/:id/revoke`
- `GET /api/admin/settings`, `PATCH /api/admin/settings`
- `GET /api/admin/devices`, `POST /api/admin/devices/:id/deactivate`, `POST /api/admin/devices/:id/revoke`
- `GET /api/admin/licenses`, `POST /api/admin/licenses/:id/revoke`, `POST /api/admin/licenses/:id/renew`
- `GET /api/admin/subscriptions`, `POST /api/admin/subscriptions/:id/manage`
- `GET /api/admin/payments`, `GET /api/admin/audit-logs`

