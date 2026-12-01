# Miirra — Data Location Compliance Audit (Arts 9(5), 10(1))

**Read-only.** No infrastructure/record changes.

## Current hosting (evidence)
| Component | Location | Evidence |
|---|---|---|
| Primary DB (Neon) | **Frankfurt, `aws-eu-central-1`** | Neon connection; offshore |
| Worker (API + SPA) | Cloudflare edge (global) | `wrangler.toml` (no region pin) |
| TigerBeetle + bridge | Tripoli box `102.203.203.233` (Libya) | live, onshore |
| Auth (Clerk) | Clerk cloud (US/EU) | `clerk-auth.ts`, publishable key |
| KYC (Didit) | Didit cloud | `didit.ts` |
| Backups / DR | Neon managed (Frankfurt) | offshore |

## Assessment
- **Art 9(5) “processed and paid inside Libya”:** **NON-COMPLIANT** — the DB and parts of
  processing are offshore; only TigerBeetle is onshore.
- **Art 10(1) data residency:** **NON-COMPLIANT** — customer/financial data at rest in
  Frankfurt.
- **Outsourcing / cross-border (Clerk, Didit, Neon, Cloudflare):** requires prior approval
  / written CBL clarification (BLOCKED). Moving the primary DB alone does not establish
  compliance (Art 9(5) covers processing, backups, DR and third-party processors).

## Required corrective action (not executed)
1. Migrate Neon to an onshore Libya region (or in-country hosting) for primary + backups.
2. Pin/verify Worker processing and any sub-processors onshore; document each.
3. Obtain CBL written clarification/approval for Clerk (auth) and Didit (KYC) cross-border
processing, or use onshore equivalents.
4. Re-audit after migration (data at rest + in transit + backups + DR).