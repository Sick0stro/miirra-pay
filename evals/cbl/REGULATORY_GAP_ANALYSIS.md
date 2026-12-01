# Miirra — Regulatory Gap Analysis

**Read-only.** Prioritized gaps. No code/schema/record/TB changes.

## BLOCKED (cannot operate live until resolved)
| # | Gap | Articles | Needs |
|---|---|---|---|
| B1 | No CBL payment/e-money authorization | 5, 6, 7 | licence / registration; legal entity (AMADAT) |
| B2 | Data residency offshore (Neon Frankfurt) | 9(5), 10(1) | onshore migration + sub-processor approval |
| B3 | No bank settlement / clearing agreement | 12, 13, 14, 15 | Nuran (or other) agreement + CBL approval |
| B4 | LYPay participation not authorized; no creds | 7, 13, 14 | LYPay credentials + participant authorization |
| B5 | Card programme not implemented | 10 | scheme sponsor, PCI DSS, issuance |
| B6 | USD/EUR wallets not authorized | 9(5) | separate authorization / legal structure / CBL clarification |
| B7 | Customer agreements / ToS | 26 | legal review |
| B8 | Cross-border KYC/auth (Clerk, Didit) | 9, 16–25 | CBL approval or onshore equivalents |

## PARTIALLY COMPLIANT (technical controls present)
- AML monitoring (`aml.ts`), audit chain (`audit.ts`), reconciliation (`reconciliation.ts`),
  consumer protection (`consumer.ts`), segregation accounts (`ledger-codes.ts`),
  sandbox perimeter (`cbl-perimeter.ts`).

## COMPLIANT (technical, tested)
- Internal LYD transfer ledger correctness, two-phase, idempotency, audit, reconciliation,
  per-account mirror (`wallet_transactions`), 299 LYD/24h KYC gate.

## Roadmap (post-audit, requires authorization)
1. Entity + licence (B1) with AMADAT counsel.
2. Onshore migration (B2) before any live data.
3. Bank agreement (B3) → enable LYPay B/C (B4).
4. Card programme (B5) via sponsor.
5. USD/EUR + ToS (B6/B7) legal.
6. Re-audit with evidence.

**Overall: NOT YET VERIFIED / BLOCKED for live operation.** Technical readiness is high;
legal, residency, bank and card dependencies are open.