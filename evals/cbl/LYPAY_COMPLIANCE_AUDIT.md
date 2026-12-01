# Miirra Pay — LYPay Integration & Financial Architecture Compliance Audit

**Mode:** READ-ONLY. No database schemas, migrations, financial records or production
financial code were modified during this audit. (Two additive, non-financial fixes were
shipped separately: the Clerk refresh fix and the in-app Didit verify screen.)

**Method:** evidence from the actual repository (files, endpoints, tables). A feature is
marked implemented only where a real code path exists; mocks/placeholders are called out.

---

## Architecture map (3 layers)

| Layer | Responsibility | Where |
|---|---|---|
| Financial Core | wallets, internal transfers, ledger of record | `src/ledger-service.ts`, `src/ledger.ts`, TigerBeetle bridge `ledger-service.mjs` |
| Payment Orchestration | LYPay rail, webhooks, external transfers | `src/lypay.ts`, `src/routes/withdrawals.ts`, `src/routes/topups.ts`, `src/routes/webhooks.ts` |
| Compliance | KYC/AML/perimeter/audit | `src/cbl-perimeter.ts`, `src/aml.ts`, `src/kyc.ts`, `src/audit.ts`, `src/didit.ts` |

**Source of truth for balances:** TigerBeetle (the `balance` endpoint reads it ledger-first).
**Neon `miirra_pay`** holds the queryable projection (`wallet_transactions`, `ledger_transfer_bindings`),
KYC (`wallet_kyc_documents`, `vendor_verifications`), audit, and disputes. It is a mirror/reporting
store, not a competing source of truth.

---

## Route A — Miirra → Miirra (internal)

**Status: COMPLIANT (internal).**

| Requirement | Implementation | Evidence |
|---|---|---|
| Two-phase atomic movement | pending → post/void, linked chains | `ledger-service.ts` `createWalletTransfer` / `postPendingTransfers` |
| Idempotency | deterministic transfer ids + unique `idempotency_key` | `ledger-codes.ts` `transferIdFor`; `payment_transactions` unique idx |
| Balance validation / no overdraft | TigerBeetle account flag `debits_must_not_exceed_credits` | `ledger-service.ts` `ensureAccount` |
| Double-entry | every leg has debit+credit | `ledger_transfer_bindings` |
| Immutable audit | hash-chained audit log | `audit.ts` |
| Per-account history (no TB scan) | `wallet_transactions` mirror (unique per tx+account) | `routes/wallets.ts` `recordWalletTx` |
| Limits / tiers / KYC | rail caps, SDD/CDD/EDD, >299/24h verified, >1000 face | `risk-policy.ts`, `kyc.ts` |
| Independence from LYPay | internal path never calls LYPay | `routes/wallets.ts` |

Notes: internal transfers do not depend on LYPay availability (directive §3A satisfied).

---

## Route B — Miirra → LYPay (outbound withdrawal)

**Status: PARTIALLY COMPLIANT — BLOCKED on LYPay credentials + participant authorization.**

| Requirement | Implementation | Evidence |
|---|---|---|
| Two-step initiate→confirm | `POST /api/withdrawals/initiate` → `/confirm` | `routes/withdrawals.ts` |
| Acknowledged ≠ settled | hold stays PENDING until final outcome | `createWithdrawalHold` (pending) |
| Final outcome via webhook | `transaction_status_update` → post/void | `routes/webhooks.ts` |
| HMAC verification | fail-closed HMAC | `webhook-hmac.ts` |
| Dedupe / out-of-order | `provider_event_id` unique + `FOR UPDATE` | `payment_webhook_events` |
| Status enquiry | `GET /api/withdrawals/:id/status` | `routes/withdrawals.ts` |
| Same-account + typed IBAN | enforced | `routes/withdrawals.ts` |
| Refund/reversal | `createPostedRefund` | `ledger-service.ts` |

**BLOCKED:** no `LYPAY_*` credentials; Miirra's direct-participant authorization is not
established (directive §3B). Until then this route is exercised only against the mock LYPay.

---

## Route C — LYPay → Miirra (inbound top-up)

**Status: PARTIALLY COMPLIANT — BLOCKED on LYPay + settlement arrangements.**

| Requirement | Implementation | Evidence |
|---|---|---|
| Credit notice handling | `transaction_credit_notice` | `routes/webhooks.ts` |
| Dedupe (no double credit) | unique event id + idempotent credit by deposit ref | `postTopUpCredit` (`exists` = already credited) |
| Unmatched credits logged, never dropped | `unmatched_inbound_credits` | `routes/topups.ts` |
| Settlement/finality | credit only on confirmed match | `postTopUpCredit` |

**BLOCKED:** inbound settlement/finality depends on the participating institution's arrangements
and LYPay creds (directive §3C).

---

## TigerBeetle & Ledger Integrity (directive §TIGERBEETLE)

- **TigerBeetle status:** real cluster (0.18) + authenticated bridge live; two-phase, idempotent,
  pending timeouts. Verified live (transfers 201, balances persist, source=tigerbeetle).
- **Existing ledger status:** Neon `miirra_pay` is the queryable projection + compliance record.
- **Relationship / source of truth:** TigerBeetle = balances (authoritative); Neon = mirror/reporting.
- **Duplicate risks:** mitigated — deterministic transfer ids, unique `(transaction_id, account_id)`
  in `wallet_transactions`, unique `tb_transfer_id` bindings, event-id dedupe.
- **Balance consistency:** `reconciliation.ts` (1:1 backing + segregation) + `mismatch` flag.
- **Failure recovery:** retries classified (`allSettled`/`realFailures`); TB success + DB fail →
  recoverable by re-deriving deterministic ids; LYPay decline → void hold.
- **LYPay compatibility:** LYPay is an external rail; internal engine independent.

---

## Findings (prioritized)

| # | Severity | Finding | Component |
|---|---|---|---|
| 1 | BLOCKED | No LYPay creds / participant authorization | withdrawals, topups |
| 2 | BLOCKED | TigerBeetle not yet used for cross-request balances in some paths (mock fallback) | ledger |
| 3 | HIGH | Inbound settlement finality unverified (depends on institution) | topups |
| 4 | MEDIUM | `mismatch` projection drift on legacy test accounts | balance |
| 5 | MEDIUM | Real camera/OCR not implemented (simulated) | scan |
| 6 | LOW | Audit report is a point-in-time snapshot | evals |

No CRITICAL issues found in the internal route. No funds-loss path identified in code review.

## Roadmap
1. Obtain LYPay creds + confirm participant authorization → enable Route B/C for real.
2. Move Neon to onshore (Art. 10) before live operation.
3. Real camera + OCR.
4. Continuous compliance report on every financial change (per directive).

**Overall status: PARTIALLY COMPLIANT** (internal COMPLIANT; external BLOCKED on credentials/authorization).