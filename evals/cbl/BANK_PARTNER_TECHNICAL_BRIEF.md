# Miirra Pay — Bank Partner Technical Brief (Articles 13–14)

**For:** Licensed Libyan commercial bank (Nuran / Jumhouria / Aman) — sponsorship & settlement.
**Purpose:** Technical due-diligence pack for a **Technical Service Provider / Payment Facilitator** model under Arts 13–14, where the **bank holds the safeguarding/settlement account and LYPay participant credentials**, and Miirra operates the wallet front-end, merchant network and TigerBeetle subledger under a signed agreement.

## 1. What the bank holds vs what Miirra operates
| Responsibility | Holder | Notes |
|---|---|---|
| Safeguarding / settlement account (SETTLEMENT_AGGREGATION) | **Bank** | 1:1 backing of customer e-money |
| LYPay participant credentials (KYB, token, HMAC) | **Bank** | Miirra never sees the secret |
| Customer e-money subledger | **Miirra (TigerBeetle)** | two-phase, idempotent, no overdraft |
| Wallet UX, merchant network, support | **Miirra** | React app + API |

## 2. Ledger integrity (evidence)
- **TigerBeetle** cluster (0.18) + authenticated HTTP bridge — real, live.
- **Two-phase** pending→post/void, `linked` chains, idempotent transfer ids, **no overdraft** (`debits_must_not_exceed_credits`).
- **Segregation accounts:** `SETTLEMENT_AGGREGATION`, `CUSTOMER_SUB_AGGREGATION`, `COMPANY_OPERATING`.
- **1:1 reconciliation:** `reconciliation.ts` + `GET /api/compliance/reconciliation` (ledger vs DB, segregation, mismatch flag).
- **Hash-chained audit:** `audit.ts` + `GET /api/compliance/audit/verify` (tamper-evident).
- **Per-account history:** `wallet_transactions` mirror (queryable, unique per tx+account) — no TigerBeetle scan for history.

## 3. Controls the bank inherits
- LYD-only (`assertDomesticCurrency`), onshore-region gate (`assertApprovedRegion`).
- AML screening (`aml.ts`), tier caps (SDD/CDD/EDD), 299 LYD/24h KYC gate, >1,000 LYD face gate.
- Idempotency, HMAC webhooks, dedupe, unmatched-credit logging.

## 4. What we ask the bank for
1. A **settlement/safeguarding account** agreement (Art 14) + CBL LYPay participant credentials.
2. Confirmation of the **settlement/finality** arrangements (Arts 13–15).
3. Joint **CBL preliminary application** (Arts 5–7) with Miirra as the technical provider.

## 5. Status
Technical: **COMPLIANT (internal)** · Legal/settlement: **BLOCKED** pending the bank agreement + CBL licence. The app is live and demonstrable at `pay.miirra.com`.