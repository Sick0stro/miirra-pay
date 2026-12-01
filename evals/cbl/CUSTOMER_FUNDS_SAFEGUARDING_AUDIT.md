# Miirra — Customer Funds Safeguarding Audit (Arts 12, 14, 15)

**Read-only.** No TigerBeetle/ledger/record changes. Distinguishes *technical accounting
correctness* from *actual safeguarding of customer funds*.

## Architecture (evidence)
- **Ledger of record:** TigerBeetle (real cluster + bridge), two-phase pending→post/void.
- **System accounts:** `SETTLEMENT_AGGREGATION` (حساب التسوية), `CUSTOMER_SUB_AGGREGATION`,
  `COMPANY_OPERATING` (`src/ledger-codes.ts`).
- **Projection/reporting:** Neon `miirra_pay` (`ledger_transfer_bindings`, `wallet_transactions`).
- **Reconciliation:** `src/reconciliation.ts` — 1:1 backing + segregation; `GET /api/compliance/reconciliation`.

## Assessment against the 8 required demonstrations
| # | Requirement | Status | Evidence / note |
|---|---|---|---|
| 1 | Customer funds separated from operating funds | COMPLIANT (technical) | separate system accounts; `reconcileLedger` segregation check |
| 2 | E-money issued ↔ safeguarded bank funds | NOT YET VERIFIED | no bank settlement account agreement (Art 13/14 BLOCKED) |
| 3 | TB balances ↔ Neon ledger reconciled | COMPLIANT (technical) | `reconciliation.ts`; `mismatch` flag |
| 4 | Customer liabilities ↔ bank collection/settlement | BLOCKED | no bank account (Nuran) agreement |
| 5 | Pending deposits treated correctly | COMPLIANT (technical) | `topup_intents` pending; credit only on match |
| 6 | Uncleared deposits | COMPLIANT (technical) | `unmatched_inbound_credits` (logged, never dropped) |
| 7 | No premature wallet crediting | COMPLIANT (technical) | `postTopUpCredit` only on confirmed match |
| 8 | Complete auditability | COMPLIANT (technical) | hash-chained `audit.ts` |

## Key distinction
The **technical** subledger/reconciliation controls are in place and tested. **Actual
safeguarding** (bank funds ring-fenced, 1:1 backing with a real bank settlement account,
Art 14 agreement) is **BLOCKED** on the bank partnership and CBL licence. Do not represent
technical reconciliation as proof of safeguarding.