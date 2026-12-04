# Testing Matrix & Scenario Coverage

## Automated Test Suites

| Package | Command | Coverage |
|---|---|---|
| `licensing-server/` | `npm test` | **41 tests / 13 suites**: MongoDB schemas & Atlas data-boundary audit, client secret isolation audit, token separation & reuse revocation, email verification, Ed25519 challenge-response, device limits, trial abuse/expiry, key rotation, Razorpay raw-body HMAC & idempotent webhooks, refund/chargeback revocation, admin RBAC & audit logging |
| `desktop/` | `npm test` | **8 tests / 4 suites**: Win DPAPI / Linux Secret Service (refusing `basic_text`) / macOS Keychain adapters, Ed25519 private key vault protection, HTTP trial activation, app update preservation (`1.0.0 -> 1.1.0`), 24h sync & server outage tolerance, 7-day offline lease & `expiresAt` caps, clock rollback detection & server healing, revocation tombstones |
| `backend/` | `npx tsx --test tests/validation.test.ts tests/entitlement.test.ts` | **13 tests / 3 suites**: Local Ed25519 verification, tamper rejection, atomic `SELECT ... FOR UPDATE` invoice limits, existing Zod & invoice calculation regression tests |
| `frontend/`, `agent/` & `admin-portal/` | `npm run build` | TypeScript strict typecheck + Vite/tsc production build verification |

## Cross-Platform Native Verification Status

| Platform | Automated Unit/API Status | Native Packaging / Runtime Status |
|---|---|---|
| **Linux x64** | Passed on host Linux x64 (`node v24.22.1`) | AppImage & DEB buildable locally; verify interactive `gnome-keyring` prompt on GNOME session |
| **Windows 10/11 x64** | DPAPI adapter logic & `win32` path logic verified via unit mocks | Requires native `windows-latest` CI or Windows 10/11 host to execute `.exe` & live DPAPI check |
| **macOS x64 & arm64** | Keychain adapter logic & `darwin` path logic verified via unit mocks | Requires native `macos-latest` CI / Mac hardware for `.dmg`, Apple Developer ID signing & `notarytool` notarization |

*Final Phase 11 execution will run a consolidated security, Atlas-boundary, and full existing invoice regression check across all packages.*

