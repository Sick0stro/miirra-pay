# Miirra Pay — Neon → Tripoli Migration Plan (Arts 9(5), 10(1))

**Goal:** move the primary PostgreSQL + backups off Neon (Frankfurt) onto onshore Tripoli infrastructure, **without breaking the working app**.

## Current state
- Worker DB driver: **Neon HTTP** (`@neondatabase/serverless`) — fetch-based, cannot speak TCP Postgres.
- Onshore Postgres: **ready** on `102.203.203.233` (`miirra_auth_db`, `miirra_pay` schema, 17 tables).
- Blocker: Workers can't open TCP to the box; Cloudflare Tunnel is HTTP-only.

## Target design (dual-path, zero-break)
Use **Cloudflare Hyperdrive** (Worker-native Postgres pooling, no TCP from the Worker) with a **fallback to Neon HTTP** so the app never breaks:
- If `HYPERDRIVE` binding configured → `drizzle-orm/postgres-js` over Hyperdrive (onshore).
- Else → current Neon HTTP driver (offshore).
Queries unchanged; only `src/db/index.ts` gains a branch.

## Steps
1. **Prep (done):** onshore Postgres + schema + encrypted local backups.
2. **Connectivity:** create a Hyperdrive config pointing at the onshore Postgres; confirm Cloudflare can reach `102.203.203.233:5432` (open the port to Cloudflare or use a private link). If unreachable, keep Neon.
3. **Code (reviewed):** dual-path `getDb` (Hyperdrive binding → postgres-js; else Neon HTTP). Typecheck + build + staging test.
4. **Data:** replicate/migrate `miirra_pay` (and required `public` auth tables) to onshore; verify row counts + reconciliation.
5. **Cutover:** set `HYPERDRIVE` binding; monitor `/health` + reconciliation; keep Neon as rollback.
6. **Backups/DR:** onshore encrypted backups + tested restore.
7. **Re-audit** data at rest/in transit/backups/DR.

## Rollback
Remove the `HYPERDRIVE` binding → app falls back to Neon HTTP. No data loss (Neon retained until sign-off).

## Note
This is a **reviewed change to the financial DB layer** — not a blind env swap. The app stays working throughout (dual-path). The GitHub billing lock is unrelated to this migration or to Cloudflare deploys.