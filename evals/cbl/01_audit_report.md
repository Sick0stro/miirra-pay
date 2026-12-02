# 01 — CBL Audit Index (canonical entry point)

> This file is the **index** for the CBL compliance audit. The detailed, de-duplicated
> analysis lives in the documents below — this page only routes to them and records
> article coverage (Arts 5–28) so the CI binding (E1) has a single source of truth.

## Canonical documents (read in this order)
1. `ELECTRONIC_PAYMENT_REGULATION_AUDIT.md` — scope, what Miirra operates, headline determinations.
2. `ARTICLE_BY_ARTICLE_COMPLIANCE_MATRIX.md` — Arts 5–28, requirement → evidence → status.
3. `MIIRRA_SERVICE_AUTHORIZATION_MATRIX.md` — each service → authorization required.
4. `CUSTOMER_FUNDS_SAFEGUARDING_AUDIT.md` — Arts 12/14/15 vs TigerBeetle/Neon.
4b. `DATA_LOCATION_COMPLIANCE_AUDIT.md` — Arts 9(5)/10(1) residency.
5. `CARD_PROGRAMME_REGULATORY_AUDIT.md` — Art 10 cards.
6. `REGULATORY_GAP_ANALYSIS.md` — prioritized BLOCKED/PARTIAL/COMPLIANT + roadmap.
7. `BANK_PARTNER_TECHNICAL_BRIEF.md` — Arts 13–14 bank pack.
8. `NEON_TO_TRIPOLI_MIGRATION_PLAN.md` — residency migration (dual-path).

## Article coverage
Art. 5–7 (licensing) · Art. 9 (obligations, incl. 9(5) prepaid/LYD/onshore, 9(8) AML) ·
Art. 10 (cards/residency) · Art. 11 (mobile) · Art. 12–15 (funds segregation, bank, agreements, e-money) ·
Art. 16–25 (data/security) · Art. 26 (agreements) · Art. 27 (audit) · Art. 28 (consumer).

## Machine artifacts (not prose)
- `run_all_evals.mjs`, `checklist_bindings.mjs`, `cbl_checklist.md` — eval harness + bindings.
- `bindings_result.json`, `latest_eval.log` — outputs.
- `02_cbl_readiness_dossier.md` (AMADAT), `03_amadat_entity_checklist.md` — entity/legal.
- `LYPAY_COMPLIANCE_AUDIT.md` — LYPay-specific (3 routes + TigerBeetle integrity).
- `miirra_pay_mesh_integration.md`, `README_AGENT_LOOP.md` — mesh + loop docs.

**Overall status:** internal controls COMPLIANT (technical); live operation BLOCKED on
CBL authorization, onshore residency, bank sponsorship and LYPay credentials.