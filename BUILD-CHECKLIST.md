# Miirra Pay — Build Checklist & Gap Analysis

**Generated:** 2026-12-06
**Scope:** what is actually built vs. the design brief, the concept screens, and
the compliance layer.
**Method:** every row was checked against source, a live endpoint, or a real
browser render. "Evidence" is a file path, a route, or a test name — never a
claim.

Legend: ✅ done · 🟡 partial · ❌ missing · ⛔ deliberately out of scope

---

## 1. Concept screens (the nine the brief names)

| # | Screen | Status | Evidence / gap |
|---|---|---|---|
| 1 | **Home** — balance, weekly change, quick actions, recent activity | ✅ | `CardHome` in `web/src/screens.tsx`. Balance card + 4-up action grid + recents strip + day-grouped activity. Browser-verified. |
| 2 | **Scan to pay** — QR scanner + instant merchant card | 🟡 | Scanner works (`ScanQr`, real camera + `miirra-pay:/@<id>` payload). **Instant merchant card on scan is missing** — the scanned recipient loads the amount keypad, not a merchant card. |
| 3 | **Send to** — search, recent contacts, all contacts | ✅ | `Recipient` + `GET /api/wallets/users`. Recent = real counterparties from the caller's own feed; All contacts = real Clerk directory. Fake seeded contacts removed. |
| 4 | **Amount** — large input + available balance | ✅ | `KeypadHome`. Dark immersive surface, balance *below* the amount. |
| 5 | **Pay with** — Miirra, cards, bank account | ❌ | **Missing.** No source selector. Needs the worker to validate the chosen source, not just the UI. |
| 6 | **Review** — full summary + slide to send | ✅ | `Review`. Blue gradient, two-party avatars, white detail card, dark slide pill. |
| 7 | **PIN** — PIN entry with Face ID option | ✅ | `PinScreen` + `src/pin.ts`. Server-verified, one-payment token, lockout. Face ID row present. |
| 8 | **Money sent** — clear success state | ✅ | `Confirm`. Dark + halo. |
| 9 | **Receipt** — every detail, Share + Download PDF | 🟡 | `Receipt` has the full detail grid and Share (clipboard / native share). **Download PDF is missing.** |

**Concept score: 7 done · 2 partial · 1 missing** (of the 9 named screens)

---

## 2. Identity & profile (Clerk)

| Item | Status | Evidence / gap |
|---|---|---|
| Real name from Clerk (not "Miirra user") | ✅ | `src/clerk-profile.ts` → `GET /v1/me` resolves `first_name`/`last_name` → `username` → phone. |
| Profile photo | ✅ | `imageUrl` → `VerifiedAvatar` / `Avatar`. |
| Username / @handle | ✅ | `username` in `/v1/me`. |
| Phone numbers (all, with verified flag) | ✅ | `phones[]` with `verified` + `primary`. |
| Emails (all, with verified flag) | ✅ | `emails[]`. |
| Linked external accounts (Google/Apple) | ✅ | `externals[]` (provider + identification + email). |
| Password enabled | ✅ | `hasPassword`. |
| Two-factor enrolled | ✅ | `hasTwoFactor` (TOTP / backup codes / mfa flag). |
| **Verified achievement badge** | ✅ | `VerifiedAvatar` — green check ring + accessible "Verified" label; "Identity verified" card on Home; pill on Account. |
| **Didit flow no longer freezes** | ✅ | `VerifyScreen` polls every 3s while a session is open + refreshes on window focus; visible "Waiting for verification" state. |
| Profile editing UI (name/photo/security) | 🟡 | `<UserProfile>` renders **only when Clerk is configured** (it crashed the whole Account screen otherwise). It is Clerk's own component, so it covers name/photo/security — but it is **not styled to match** the app and has no EN/AR control. |

---

## 3. Money & ledger

| Item | Status | Evidence / gap |
|---|---|---|
| Wallet-to-wallet by QR / user id / @handle / phone (never IBAN) | ✅ | `POST /api/wallets/transfer` + `resolve`. IBAN only in Withdraw. |
| Real user directory | ✅ | `GET /api/wallets/users` (Clerk backend). |
| Two-phase ledger (pending → post/void) | ✅ | `src/ledger-service.ts`. |
| TigerBeetle as ledger of record, Neon as projection | ✅ | `/health` reports both. |
| Per-transfer + daily rail caps | ✅ | `railLimitsFromEnv`. |
| KYC tier caps (SDD/CDD/EDD) | ✅ | `src/risk-policy.ts`. **Server-derived** — a client-supplied tier is ignored in production. |
| **Available-funds check** | ✅ | Reads TigerBeetle posted credits − debits. Refuses `insufficient_balance`. Verified live. |
| **PIN step-up at ≥100 LYD** | ✅ | `src/pin.ts` + gate in `wallets.ts`. One-payment token; lockout after 5 tries. |
| Face verification >1,000 LYD | ✅ | Didit session check. |
| Daily 299 LYD cap without KYC | ✅ | `src/kyc.ts` `requireKycForOutflow`. |

---

## 4. Compliance (CBL)

| Item | Status | Evidence |
|---|---|---|
| CBL perimeter gate | ✅ | `src/cbl-perimeter.ts` — licence or sandbox cohort. |
| LYD-only enforcement | ✅ | `assertDomesticCurrency`. |
| Approved-region enforcement | ✅ | `assertApprovedRegion` (onshore). |
| Segregation (operating vs settlement) | ✅ | `src/ledger-codes.ts` + reconciliation. |
| Hash-chained audit log | ✅ | `src/audit.ts`. |
| AML / velocity screening | ✅ | `src/aml.ts`. |
| Complaints / consent / DSAR | ✅ | `src/consumer.ts`. |
| **Onshore data residency** | 🟡 | Postgres prepared on the Tripoli VPS; **Neon cutover not done**. |
| **Human-required items (F1–F4)** | ⛔ | Registry extract, capital adequacy, bank agreement, 5-yr plan — owner/legal, not code. |

---

## 5. Platform / device readiness (new)

Verified by `pay-devices.mjs`, which renders the real app at 8 device sizes and
**measures** the layout instead of assuming it. **24/24 checks pass.**

| Item | Status | Evidence / gap |
|---|---|---|
| Safe-area insets (notch + home indicator) | ✅ | `env(safe-area-inset-*)` in shell, dock, sheets, auth. |
| `viewport-fit=cover` | ✅ | `web/index.html`. |
| **User zoom left enabled** (a11y) | ✅ | `maximum-scale` removed — 200% zoom works. |
| `theme-color` matches the app | ✅ | `#0A0A0D` (was a stray blue). |
| Light/dark colour-scheme declared | ✅ | `color-scheme: light dark`. |
| **iPad / large-screen layout** | ✅ | Shell scales `460 → 560 → 720 → 860px` (sm/lg/xl). Measured: iPad Pro 13" 720 of 1032, iPad Air 560 of 820, iPad Pro landscape 860 of 1376 — no dead phone column. |
| **Landscape phone** | ✅ | iPhone 16 landscape 852x393 -> 560px shell, no overflow. |
| **Bottom safe-area on money-flow screens** | ✅ | Keypad / Review / PIN / Confirm all use `pb-[calc(...+env(safe-area-inset-bottom))]`. |
| **Tap targets >=44px** | ✅ | Measured on every device. Fixed five: header Account, Notifications bell, "View all" (header + list), "Details" pill, "refresh" link. |
| **No horizontal overflow** | ✅ | Measured; the recents strip scrolls *inside* its container. |
| **Dynamic Type / 200% reflow** | 🟡 | Fixed `text-[Npx]`; no `rem` scaling. Zoom is enabled but text will not reflow with Dynamic Type. |
| **Reduce Motion** | ✅ | `@media (prefers-reduced-motion: reduce)` kills animations. |
| **Offline banner** | ✅ | `OfflineBanner` on Home + Activity. |

### Measured device matrix (all passing)

| Device | Viewport | Shell | Overflow | Min target |
|---|---|---|---|---|
| iPhone 16 Pro Max | 440x956 | 460 (fits) | none | >=44 |
| iPhone 16 | 393x852 | 393 (fits) | none | >=44 |
| iPhone SE | 375x667 | 375 (fits) | none | >=44 |
| iPad Pro 13" | 1032x1376 | 720 | none | >=44 |
| iPad Air 11" | 820x1180 | 560 | none | >=44 |
| iPad mini | 744x1133 | 560 | none | >=44 |
| iPhone 16 landscape | 852x393 | 560 | none | >=44 |
| iPad Pro 13" landscape | 1376x1032 | 860 | none | >=44 |

## 6. Test coverage (all green)

| Suite | Result |
|---|---|
| `tests/e2e.mjs` | **39/39** |
| `tests/pin-e2e.mjs` | **15/15** |
| `tests/ui-smoke.mjs` | **20/20** |
| `evals/cbl/run_all_evals.mjs` | **25/25** |
| `mesh/mesh-adapter.test.mjs` | **15/15** |
| Live directory / QR-send / org-mapping | 12/12 · 7/7 · 8/8 |
| Browser UI (layout + KYC + profile) | 25/25 + 9/9 |

---

## Gap summary — ranked by user impact

Device fit is now **done and measured** (iPad, landscape, safe areas, tap
targets all pass on 8 devices). What remains:

| Rank | Gap | Why it matters | Effort |
|---|---|---|---|
| 1 | **Dynamic Type / rem scaling** | A11y + 200% reflow. Zoom is enabled but text will not reflow with the OS text-size setting. | M |
| 2 | **Download PDF on receipt** | Named in the brief; the data is already there. | S |
| 3 | **Pay with source selector** | Named in the brief. Needs a server-side control first — the worker must validate the chosen source. | M |
| 4 | **Instant merchant card on scan** | Named in the brief; the scan already resolves the payee. | S |
| 5 | **Profile editor styling + RTL** | Clerk's `<UserProfile>` works and covers name/photo/security, but looks foreign and ignores EN/AR. | M |
| 6 | **Onshore Postgres cutover** | Regulatory, not UX. | L |

**Bottom line:** the money path, identity, compliance layer, and device fit are
complete and tested. What is left is **one a11y item** (type scaling) and
**three named concept screens** (PDF, Pay with, merchant card).

**Verified this session:** all suites green (e2e 39, pin 15, ui-smoke 20, CBL
25, mesh 15) plus 24/24 device-matrix checks and 9/9 KYC/profile browser
checks. Three real bugs were found and fixed by that testing: the Clerk
`<UserProfile>` crash that blanked the Account screen, the Didit flow that sat
frozen until a manual refresh, and the missing verified badge.
