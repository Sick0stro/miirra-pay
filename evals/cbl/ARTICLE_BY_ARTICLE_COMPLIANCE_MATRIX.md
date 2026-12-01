# Miirra — Article-by-Article Compliance Matrix

Classifications: COMPLIANT · PARTIALLY COMPLIANT · NON-COMPLIANT · BLOCKED · NOT YET VERIFIED.
“Interpretation” = not a confirmed verbatim legal reading (PDF not machine-parsed).

| Art | Requirement (summary) | Affected service | Existing implementation (evidence) | Status |
|---|---|---|---|---|
| 5 | Registration of payment service providers | whole service | entity not registered; `03_amadat_entity_checklist.md` F1 | BLOCKED |
| 6 | Preliminary approval + operational testing | pilot | `CBL_SANDBOX_MODE` + `CBL_SANDBOX_USER_IDS` (`cbl-perimeter.ts`) | PARTIALLY COMPLIANT (sandbox exists; formal approval BLOCKED) |
| 7 | Operating authorization | live ops | `requireCblPerimeter` license gate (`cbl-perimeter.ts`) | BLOCKED (no licence) |
| 9(5) | Prepaid, LYD, processed/paid inside Libya | all money | `assertDomesticCurrency` (LYD), `assertApprovedRegion` (onshore) — but hosting offshore | NON-COMPLIANT (data location) |
| 9(8) | AML/CFT monitoring | transfers | `aml.ts screen` blocks high-severity | PARTIALLY COMPLIANT |
| 10(1) | Card infrastructure / data residency | cards, data | offshore Neon; visual card only | NON-COMPLIANT / BLOCKED |
| 11 | Mobile payment requirements | app | React PWA; LYPay mobile rail BLOCKED | NOT YET VERIFIED |
| 12 | Customer funds segregation | ledger | `SETTLEMENT_AGGREGATION`, `CUSTOMER_SUB_AGGREGATION`, `COMPANY_OPERATING` accounts (`ledger-codes.ts`) | COMPLIANT (technical) |
| 13 | Commercial bank responsibilities | settlement | no bank agreement (Nuran) | BLOCKED |
| 14 | Bank / provider agreements | clearing | no signed agreement | BLOCKED |
| 15 | E-money issuance + reconciliation | ledger | `reconciliation.ts` 1:1 backing + segregation; `GET /api/compliance/reconciliation` | COMPLIANT (technical) |
| 16–25 | Data protection, confidentiality, security | platform | `audit.ts`, Clerk auth, secrets server-side; PDPR `consumer.ts` | PARTIALLY COMPLIANT |
| 26 | Customer agreements | legal | ToS/templates BLOCKED (legal) | BLOCKED |
| 27 | Audit & supervision | audit | hash-chained `audit.ts`, `GET /api/compliance/audit/verify` | COMPLIANT (technical) |
| 28 | Consumer protection | consumer | `consumer.ts` complaints 3-day, DSAR, closure | PARTIALLY COMPLIANT |

**Notes:** “COMPLIANT (technical)” means the code control exists and is tested; it does not
assert legal compliance. BLOCKED items require credentials, agreements or legal review.