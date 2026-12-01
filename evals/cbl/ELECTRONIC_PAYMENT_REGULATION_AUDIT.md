# Miirra — CBL Electronic Payment Regulation Audit

**Authority:** Central Bank of Libya — National Payments Council, *Electronic Payment
Services Regulation* (لائحة خدمات الدفع الإلكتروني), March 2020.
**Mode:** READ-ONLY. No TigerBeetle, financial records, ledgers, schemas, production
payment services, balances or transactions were modified.

**Evidence basis:** actual repository code (`src/`, `web/`), Neon schema
(`src/db/schema.ts`), and live infrastructure (Neon region, Cloudflare Worker, TigerBeetle
bridge). The regulation PDF was not machine-parsed by this model; article text is taken
from the article mapping encoded in `src/cbl-perimeter.ts` and the prior audit
(`01_audit_report.md`). Where a requirement is an interpretation, it is labelled as such.

---

## 1. Scope of this audit
Miirra Pay is a LYD electronic-money / payment service built on Cloudflare Workers + Neon
Postgres + TigerBeetle + CBL LYPay v1 + Didit/Clerk. This audit assesses it against
Articles 5, 6, 7, 9, 10, 11, 12, 13, 14, 15, 16–25, 26, 27, 28.

## 2. What Miirra operates today (evidence)
| Service | Route | Evidence |
|---|---|---|
| Internal wallet transfer (Miirra→Miirra) | `POST /api/wallets/transfer` | `routes/wallets.ts`, `ledger-service.ts` |
| Top-up (inbound) | `POST /api/topups/initiate` | `routes/topups.ts` |
| Withdrawal (outbound, LYPay) | `POST /api/withdrawals/*` | `routes/withdrawals.ts`, `lypay.ts` |
| KYC/KYB | Didit | `didit.ts`, `kyc.ts`, `routes/verifications.ts` |
| Card (visual) | MiirraCard | `web/src/MiirraCard.tsx` (no issuance) |
| Compliance | perimeter/AML/audit/consumer | `cbl-perimeter.ts`, `aml.ts`, `audit.ts`, `consumer.ts` |

## 3. Headline determinations
- **Internal LYD transfers:** technically COMPLIANT with the ledger/segregation/audit
  controls (Arts 12–15, 27) — but the *legal* authorization to operate as an electronic
  payment service is **BLOCKED** pending Art 5/6/7 licensing (see §4).
- **External LYPay (withdraw/inbound):** **BLOCKED** — no LYPay credentials and Miirra's
  participant authorization is not established (Arts 7, 13, 14).
- **Data location (Art 9(5)/10(1)):** **NON-COMPLIANT** — Neon is in Frankfurt
  (`aws-eu-central-1`); processing/data must be onshore (see DATA_LOCATION audit).
- **Cards (Art 10):** **BLOCKED/PARTIALLY** — only a visual card; no PCI DSS, sponsorship,
  issuance or settlement (see CARD_PROGRAMME audit).
- **USD/EUR wallets:** **BLOCKED** — Art 9(5) requires LYD; multi-currency is not
  authorized under the same permission (see AUTHORIZATION matrix).

## 4. Licensing position (Arts 5–7)
Miirra must hold the appropriate CBL authorization (payment service provider / e-money)
and/or operate through a licensed bank. The code enforces a *sandbox/licensed* perimeter
(`cbl-perimeter.ts requireCblPerimeter`), but the **legal authorization itself is not
held** — this is an entity/legal gap (`03_amadat_entity_checklist.md` F1–F4), not a code gap.

## 5. Prepaid / LYD / inside-Libya (Art 9(5))
`assertDomesticCurrency` (LYD-only) and `assertApprovedRegion` (onshore) are implemented
server-side, but the *hosting* is offshore, so the "processed and paid inside Libya"
limb is **NON-COMPLIANT** until onshore migration.

## 6. Status
**Overall: NOT YET VERIFIED / BLOCKED** for live operation. Technical controls are largely
present; legal authorization, data residency, card programme and LYPay participation are
open. See the companion matrices and gap analysis.