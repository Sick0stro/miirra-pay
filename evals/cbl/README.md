# evals/cbl — CBL Compliance Evidence Pack

Single source of truth for Miirra Pay's CBL (Central Bank of Libya) compliance evidence.
De-duplicated: **read `01_audit_report.md` first** — it routes to the canonical docs.

## Canonical analysis
| Doc | Covers |
|---|---|
| `01_audit_report.md` | **Index** — article coverage + routing (start here) |
| `ELECTRONIC_PAYMENT_REGULATION_AUDIT.md` | Scope, services, headline determinations |
| `ARTICLE_BY_ARTICLE_COMPLIANCE_MATRIX.md` | Arts 5–28 requirement → evidence → status |
| `MIIRRA_SERVICE_AUTHORIZATION_MATRIX.md` | Per-service authorization required |
| `CUSTOMER_FUNDS_SAFEGUARDING_AUDIT.md` | Arts 12/14/15 vs TigerBeetle/Neon |
| `DATA_LOCATION_COMPLIANCE_AUDIT.md` | Arts 9(5)/10(1) residency |
| `CARD_PROGRAMME_REGULATORY_AUDIT.md` | Art 10 cards |
| `REGULATORY_GAP_ANALYSIS.md` | Prioritized gaps + roadmap |
| `BANK_PARTNER_TECHNICAL_BRIEF.md` | Arts 13–14 bank partnership pack |
| `NEON_TO_TRIPOLI_MIGRATION_PLAN.md` | Residency migration (dual-path) |
| `LYPAY_COMPLIANCE_AUDIT.md` | LYPay 3-route + TigerBeetle integrity |

## Entity / legal
- `02_cbl_readiness_dossier.md` (AMADAT), `03_amadat_entity_checklist.md` (F1–F4).

## Machine artifacts
- `run_all_evals.mjs` — 9-layer eval harness.
- `checklist_bindings.mjs` — A1–E3 bindings + forbidden-content scanner + dossier writer.
- `cbl_checklist.md` — human checklist.
- `bindings_result.json`, `latest_eval.log` — outputs.
- `miirra_pay_mesh_integration.md`, `README_AGENT_LOOP.md` — mesh + loop.

## Run
```bash
node evals/cbl/run_all_evals.mjs        # eval harness
node evals/cbl/checklist_bindings.mjs   # bindings + forbidden scan
```

**Status:** internal COMPLIANT (technical); live BLOCKED on CBL authorization,
onshore residency, bank sponsorship, LYPay credentials.