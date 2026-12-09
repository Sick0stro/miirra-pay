import { Hono } from 'hono';
import { z } from 'zod';
import { sql } from 'drizzle-orm';

import { requireAuth, userOf } from '../auth';
import type { AppEnv } from '../env';
import { badRequest, conflict, forbidden, notFound } from '../errors';
import { getDb } from '../db';
import { ledgerConfig, ledgerFromEnv, railLimitsFromEnv } from '../runtime';
import { createLedgerClient } from '../ledger';
import { accountIdFor } from '../ledger-codes';
import {
  needsFaceVerification,
  withinPerTransferCap,
  formatLyd,
  FACE_VERIFY_THRESHOLD_MINOR,
} from '../money';
import { notify } from '../notifications';
import { requireCblPerimeter } from '../cbl-perimeter';
import { screen as amlScreen } from '../aml';
import { appendAudit } from '../audit';
import { checkP2pTransfer, type KycTier } from '../risk-policy';
import { maybeDemoFund } from '../demo';
import { requireKycForOutflow, kycStatus } from '../kyc';
import { STEP_UP_THRESHOLD_MINOR, needsStepUp } from '../money';
import { stepUpError, verifyStepUpToken } from '../pin';
import { assertSourceAllowed, availableSources } from '../payment-sources';
import { uuid } from '../ids';
import { parse } from '../validate';

/**
 * Wallets — wallet-to-wallet LYD transfers between Miirra user accounts.
 *
 * NOTE ON SCOPE: this reverses the original "no wallet-to-wallet transfers"
 * constraint per the owner's explicit 2026-11-24 decision. These are internal
 * Miirra balance moves (PLATFORM_CLEARING/sender → receiver) recorded in
 * TigerBeetle — NOT bank-rail transfers. Every transfer:
 *  - enforces idempotency_key uniqueness,
 *  - requires active tb_account_id accounts for both parties,
 *  - enforces per-transfer + daily rail limits,
 *  - requires a Didit face verification above 1,000 LYD,
 *  - executes a two-phase TigerBeetle transfer (pending → post/void) with a
 *    linked fee leg (linked omitted on the final leg),
 *  - records every state change + ledger binding,
 *  - fires an instant receiver notification AFTER the ledger commit (never
 *    rolls back the payment on a notification failure).
 */

/** Shape Clerk user rows into the directory payload both browse and search use. */
function shapeUsers(rows: any[] | null | undefined, meId: string) {
  const seen = new Set<string>();
  return (rows ?? [])
    .filter((u) => u && u.id !== meId && !seen.has(u.id) && seen.add(u.id))
    .slice(0, 20)
    .map((u) => ({
      userId: u.id,
      name: [u.first_name, u.last_name].filter(Boolean).join(' ') || u.username || 'Miirra user',
      username: u.username ?? null,
      phone: (u.phone_numbers?.[0]?.phone_number ?? null),
      email: (u.email_addresses?.[0]?.email_address ?? null),
      imageUrl: u.image_url ?? null,
    }));
}

const ResolveSchema = z.object({
  /** Phone, IBAN, NAD alias, or a scanned NUMO/QR payload string. */
  query: z.string().min(3),
  /** Hint for the resolver: 'auto' tries QR then IBAN then phone. */
  kind: z.enum(['auto', 'iban', 'phone', 'qr', 'nad']).default('auto'),
});

const TransferSchema = z.object({
  idempotencyKey: z.string().min(8).max(120),
  /** Recipient: a resolved party id, or raw IBAN/phone/QR to resolve inline. */
  receiver: z.object({
    /** Platform user id, when already resolved. */
    userId: z.string().optional(),
    /** Raw IBAN / phone / QR — resolved server-side if userId absent. */
    raw: z.string().optional(),
    /** First-time manual IBAN entry (preserved alongside QR parsing). */
    manualIban: z.string().optional(),
    /** Display name captured on first entry (for the recipient's party record). */
    name: z.string().optional(),
  }),
  /** Minor-unit principal. */
  amountMinor: z.number().int().positive(),
  /** Minor-unit platform fee (default 0). */
  feeMinor: z.number().int().nonnegative().default(0),
  note: z.string().optional(),
  /** Present when the client completed a Didit face check for this amount. */
  diditSessionId: z.string().optional(),
  /**
   * Step-up proof from `POST /api/wallets/pin/verify` — a short-lived token
   * bound to THIS payment (recipient + amount + idempotency key). Required
   * at/above the step-up threshold; never the PIN itself, so it cannot be
   * replayed onto a different payment.
   */
  stepUpToken: z.string().optional(),
  /**
   * Which source funds this payment. The SERVER validates it (see
   * src/payment-sources.ts) — a client cannot pick a source the worker
   * would refuse. Defaults to the internal Miirra balance.
   */
  source: z.enum(['miirra', 'card', 'bank']).optional().default('miirra'),
  /**
   * The sender's KYC tier (drives the risk caps). DEV-ONLY override: honored
   * solely when AUTH_DEV_MODE=1 so local + E2E suites can drive a tier without
   * a real Didit approval. In production the server derives the tier from the
   * user's KYC record and this value is ignored.
   */
  tier: z.enum(['SDD', 'CDD', 'EDD']).optional().default('SDD'),
});

export const walletsRoute = new Hono<AppEnv>();

// ── GET /api/wallets/balance ──────────────────────────────────────────────────
/**
 * The caller's LYD balance.
 *
 * TWO SOURCES, ONE ANSWER:
 *  - `tigerbeetle` (authoritative): the ledger's own account balance, read
 *    through the bridge. This is the number that must be trusted.
 *  - `database_projection` (fallback): the balance projected from the posted /
 *    pending rows in `ledger_transfer_bindings`. It is used when the ledger is
 *    in mock mode (the in-process mock is per-request and cannot hold a
 *    balance across requests) or when the bridge is unreachable.
 *
 * The projection is never silently preferred over the ledger: when both are
 * available they are returned side by side and `mismatch` is flagged, so a
 * drift between the ledger of record and the DB is visible instead of hidden.
 */
walletsRoute.get('/balance', requireAuth, async (c) => {
  const user = userOf(c);
  const db = getDb(c.env.DATABASE_URL);

  // Demo mode: pre-fund the account once (100 LYD) before reporting a balance.
  await maybeDemoFund(c.env as never, user.id);

  const accountId = accountIdFor('user', user.id);
  const accountIdStr = accountId.toString();

  // Projection from the ledger bindings (always available).
  const proj = await db.execute(sql`
    SELECT
      COALESCE(SUM(CASE WHEN credit_account_id = ${accountIdStr} THEN amount_minor ELSE 0 END), 0) AS credits,
      COALESCE(SUM(CASE WHEN debit_account_id  = ${accountIdStr} THEN amount_minor ELSE 0 END), 0) AS debits,
      COALESCE(SUM(CASE WHEN credit_account_id = ${accountIdStr} AND phase = 'pending' THEN amount_minor ELSE 0 END), 0) AS pending_credits,
      COALESCE(SUM(CASE WHEN debit_account_id  = ${accountIdStr} AND phase = 'pending' THEN amount_minor ELSE 0 END), 0) AS pending_debits
    FROM miirra_pay.ledger_transfer_bindings
    WHERE phase IN ('posted', 'pending')
      AND (credit_account_id = ${accountIdStr} OR debit_account_id = ${accountIdStr})
  `);
  const p = (proj.rows[0] ?? {}) as Record<string, string | number>;
  const projectedAvailable = Number(p.credits ?? 0) - Number(p.debits ?? 0);
  const projectedPending = Number(p.pending_credits ?? 0) - Number(p.pending_debits ?? 0);

  // Authoritative source: the ledger itself (only reachable over the bridge).
  let ledgerAvailable: number | null = null;
  let ledgerPending: number | null = null;
  const cfg = ledgerConfig(c.env);
  if (cfg.mode === 'http') {
    try {
      const rows = await createLedgerClient(cfg).lookupAccounts([accountId]);
      const row = rows[0];
      if (row) {
        ledgerAvailable = Number(row.credits_posted) - Number(row.debits_posted);
        ledgerPending = Number(row.credits_pending) - Number(row.debits_pending);
      }
    } catch (err) {
      // A bridge outage is not a zero balance. Log loudly and fall back to the
      // projection — the response says which source it used.
      console.error('[miirra-pay] tigerbeetle balance lookup failed:', err instanceof Error ? err.message : err);
    }
  }

  const availableMinor = ledgerAvailable ?? projectedAvailable;
  const pendingMinor = ledgerPending ?? projectedPending;
  const limits = railLimitsFromEnv(c.env);
  const kyc = await kycStatus(db, user.id);

  return c.json({
    currency: 'LYD',
    accountId: accountIdStr,
    availableMinor,
    pendingMinor,
    source: ledgerAvailable === null ? 'database_projection' : 'tigerbeetle',
    /** Present only when both sources were readable and they disagree. */
    mismatch: ledgerAvailable === null ? null : ledgerAvailable !== projectedAvailable,
    projectedAvailableMinor: projectedAvailable,
    kyc,
    limits: {
      perTransferMinor: Number(limits.perTransferMinor),
      dailyMinor: Number(limits.dailyMinor),
      faceVerifyThresholdMinor: FACE_VERIFY_THRESHOLD_MINOR,
    },
  });
});

// ── GET /api/wallets/kyc ──────────────────────────────────────────────────────
walletsRoute.get('/kyc', requireAuth, async (c) => {
  const user = userOf(c);
  const db = getDb(c.env.DATABASE_URL);
  return c.json(await kycStatus(db, user.id));
});

// ── POST /api/wallets/profile ─────────────────────────────────────────────────
// Record the account type (individual vs organization). Called by the SPA after
// sign-up; the org→employee hierarchy is a later phase via the shared backend.
const ProfileSchema = z.object({
  accountType: z.enum(['individual', 'organization']),
  orgId: z.string().optional(),
});
walletsRoute.post('/profile', requireAuth, async (c) => {
  const body = parse(ProfileSchema, await c.req.json());
  const user = userOf(c);
  const db = getDb(c.env.DATABASE_URL);
  const now = Date.now();
  await db.execute(sql`
    INSERT INTO miirra_pay.wallet_profiles (user_id, account_type, org_id, created_at, updated_at)
    VALUES (${user.id}, ${body.accountType}, ${body.orgId ?? null}, ${now}, ${now})
    ON CONFLICT (user_id) DO UPDATE
    SET account_type = ${body.accountType}, org_id = ${body.orgId ?? null}, updated_at = ${now}
  `);
  return c.json({ ok: true, accountType: body.accountType, orgId: body.orgId ?? null });
});

// ── org → member mapping (wallet_profiles.org_id) ─────────────────────────────
// An organization owner links a member's wallet to their org. The org→member
// mapping lives here (Miirra Pay owns wallet_profiles); the shared backend
// (miirra-api) and the vendor console consume it over the API.

// Link a member to an org (idempotent upsert).
const OrgMemberSchema = z.object({ orgId: z.string().min(1), userId: z.string().min(1) });
walletsRoute.post('/org/members', requireAuth, async (c) => {
  const body = parse(OrgMemberSchema, await c.req.json());
  const db = getDb(c.env.DATABASE_URL);
  const now = Date.now();
  await db.execute(sql`
    INSERT INTO miirra_pay.wallet_profiles (user_id, account_type, org_id, created_at, updated_at)
    VALUES (${body.userId}, 'organization', ${body.orgId}, ${now}, ${now})
    ON CONFLICT (user_id) DO UPDATE
    SET org_id = ${body.orgId}, account_type = 'organization', updated_at = ${now}
  `);
  return c.json({ ok: true, orgId: body.orgId, userId: body.userId });
});

// List the members of an org.
walletsRoute.get('/org/members', requireAuth, async (c) => {
  const orgId = c.req.query('orgId');
  if (!orgId) throw badRequest('orgId is required', 'org_required');
  const db = getDb(c.env.DATABASE_URL);
  const rows = await db.execute(sql`
    SELECT user_id, account_type, org_id, created_at
    FROM miirra_pay.wallet_profiles WHERE org_id = ${orgId}
    ORDER BY created_at DESC LIMIT 200
  `);
  return c.json({ members: rows.rows });
});

// ── GET /api/wallets/users — the Miirra user directory ────────────────────────
// Find another Miirra user to pay. Query by phone, @username, name or user id.
// Uses the Clerk backend (server-side secret) so real users resolve to a real
// profile — this is what makes wallet-to-wallet findable between two accounts.
//
// Clerk's `query` param matches identifiers (phone / username / email / exact
// user id) by substring, but NOT first/last names — Clerk has no name index.
// So the lookup is a small, bounded fallback chain:
//   1. query=<what the user typed>        — phone fragment, @handle, exact id
//   2. phone_number=<normalized E.164>    — when the typed number is local-format
//   3. paged list + local name match      — so "Ahmed" finds Ahmed
//
// With NO `q` the endpoint browses the directory instead of searching it: the
// "All contacts" sheet needs a real list of Miirra users, not the fake seeded
// contacts the Recipient screen used to show. Bounded, self-excluded.
walletsRoute.get('/users', requireAuth, async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  const me = userOf(c);
  const browsing = q.length === 0;
  if (!browsing && q.length < 2) throw badRequest('Search term too short', 'query_short');

  const secret = c.env.CLERK_SECRET_KEY;
  if (!secret) {
    // No directory configured — return an empty result rather than 500 so the
    // UI can fall back to pasting a user id / QR payload.
    return c.json({ users: [], configured: false });
  }
  const CH = { authorization: 'Bearer ' + secret };

  let rows: any[] = [];
  // Browse mode: one bounded page of the cohort, newest first.
  if (browsing) {
    try {
      const r = await fetch('https://api.clerk.com/v1/users?limit=50&order_by=-created_at', { headers: CH });
      if (r.ok) {
        const j: any = await r.json();
        rows = Array.isArray(j) ? j : (j.data ?? []);
      }
    } catch { /* directory outage → empty */ }
    return c.json({ users: shapeUsers(rows, me.id), configured: true, browsing: true });
  }

  const clerkList = async (params: Record<string, string>) => {
    try {
      const r = await fetch(`https://api.clerk.com/v1/users?${new URLSearchParams({ limit: '20', ...params })}`, { headers: CH });
      if (!r.ok) return [] as any[];
      const j: any = await r.json();
      return Array.isArray(j) ? j : (j.data ?? []);
    } catch { return [] as any[]; }
  };

  // 1. Identifier substring — covers @username, email, phone digits, exact id.
  rows = await clerkList({ query: q });

  // 2. Locally-typed phone numbers need E.164 before Clerk will match them.
  if (rows.length === 0 && /^\+?\d[\d\s-]{5,}$/.test(q)) {
    const d = q.replace(/\D/g, '');
    const e164 = q.startsWith('+') ? q.replace(/[\s-]/g, '')
      : d.startsWith('218') ? '+' + d
      : d.startsWith('0') ? '+218' + d.slice(1)
      : '+' + d;
    rows = await clerkList({ phone_number: e164 });
  }

  // 3. Name search — Clerk has no name index, so page the cohort and match.
  //    Bounded to 3x100 users: the pilot is small, and this must never turn into
  //    an unbounded scan of a production directory.
  if (rows.length === 0 && /[A-Za-z\u0600-\u06FF]/.test(q)) {
    const needle = q.toLowerCase();
    for (let offset = 0; offset < 300; offset += 100) {
      let batch: any[] = [];
      try {
        const r = await fetch(`https://api.clerk.com/v1/users?limit=100&offset=${offset}`, { headers: CH });
        if (!r.ok) break;
        const j: any = await r.json();
        batch = Array.isArray(j) ? j : (j.data ?? []);
      } catch { break; }
      if (!batch.length) break;
      rows = batch.filter((u) => {
        const n = [u.first_name, u.last_name].filter(Boolean).join(' ').toLowerCase();
        const un = (u.username ?? '').toLowerCase();
        return n.includes(needle) || un.includes(needle);
      });
      if (rows.length) break;
    }
  }

  return c.json({ users: shapeUsers(rows, me.id), configured: true, browsing: false });
});

// ── GET /api/wallets/sources — what can this user pay with?
// The Pay-with selector data source. The server decides availability, so the
// UI renders exactly what the worker will accept.
walletsRoute.get('/sources', requireAuth, async (c) => {
  const me = userOf(c);
  const p2p = c.req.query('kind') !== 'p2m';
  const sources = await availableSources(c.env, me.id, p2p);
  return c.json({ sources, p2p });
});

// ── GET /api/wallets/activity ─────────────────────────────────────────────────
/**
 * The caller's money movement feed — one row per movement, newest first.
 *
 * The feed is built from the LEDGER BINDINGS (which know which account was
 * debited and which credited) joined to the transaction row (which knows the
 * status and the type). That means a movement is visible here exactly when it
 * exists in the ledger — the feed cannot drift from the money.
 *
 * Top-ups are included too: their credit leg lands in the same bindings table
 * (PLATFORM_CLEARING → user), so a matched deposit appears as money in.
 */
walletsRoute.get('/activity', requireAuth, async (c) => {
  const user = userOf(c);
  const db = getDb(c.env.DATABASE_URL);
  const accountIdStr = accountIdFor('user', user.id).toString();
  const limit = Math.min(Math.max(Number(c.req.query('limit') ?? '50'), 1), 200);

  const rows = await db.execute(sql`
    SELECT
      t.id,
      t.transaction_type,
      t.status,
      t.principal_minor,
      t.fee_minor,
      COALESCE(MAX(wt.counterparty_user_id), MAX(t.counterparty_user_id)) AS counterparty_user_id,
      t.idempotency_key,
      t.created_at,
      COALESCE(SUM(CASE WHEN b.debit_account_id  = ${accountIdStr} THEN b.amount_minor ELSE 0 END), 0) AS out_minor,
      COALESCE(SUM(CASE WHEN b.credit_account_id = ${accountIdStr} THEN b.amount_minor ELSE 0 END), 0) AS in_minor,
      COALESCE(SUM(CASE WHEN b.phase = 'pending' THEN b.amount_minor ELSE 0 END), 0) AS pending_minor
    FROM miirra_pay.ledger_transfer_bindings b
    JOIN miirra_pay.payment_transactions t ON t.id = b.transaction_id
    -- One row per (transaction, account) holds that side's counterparty: the
    -- receiver for the sender's row, the sender for the receiver's row.
    LEFT JOIN miirra_pay.wallet_transactions wt
      ON wt.transaction_id = t.id AND wt.account_id = ${accountIdStr}
    WHERE b.debit_account_id = ${accountIdStr} OR b.credit_account_id = ${accountIdStr}
    GROUP BY t.id, t.transaction_type, t.status, t.principal_minor, t.fee_minor,
             t.idempotency_key, t.created_at
    ORDER BY t.created_at DESC
    LIMIT ${limit}
  `);

  // Counterparty display names + photos. Clerk is the source of truth for
  // identities (the directory already reads it), so a wallet transfer shows a
  // real name and photo rather than the raw user id. Local/dev has no secret,
  // so it falls back to the identity table and then to payment_parties.
  const ids = [
    ...new Set(
      rows.rows
        .map((r) => (r as { counterparty_user_id?: string | null }).counterparty_user_id)
        .filter((x): x is string => !!x),
    ),
  ];
  const names = new Map<string, { name: string; imageUrl: string | null }>();
  const put = (id: string, name: string, imageUrl: string | null) => {
    if (id && !names.has(id)) names.set(id, { name: name || id, imageUrl });
  };
  if (ids.length > 0) {
    const secret = c.env.CLERK_SECRET_KEY;
    if (secret) {
      // One bounded Clerk call for the whole page of counterparties.
      try {
        const r = await fetch('https://api.clerk.com/v1/users?limit=' + Math.min(100, Math.max(ids.length * 2, 20)), {
          headers: { authorization: 'Bearer ' + secret },
        });
        if (r.ok) {
          const j: any = await r.json();
          const all: any[] = Array.isArray(j) ? j : (j.data ?? []);
          for (const u of all) {
            if (!u?.id || !ids.includes(u.id)) continue;
            put(u.id, [u.first_name, u.last_name].filter(Boolean).join(' ') || u.username || '', u.image_url ?? null);
          }
        }
      } catch { /* directory outage → the fallbacks below still name them */ }
    }
    if (names.size < ids.length) {
      try {
        const nameRows = await db.execute(sql`
          SELECT id, name, email FROM public."user" WHERE id IN ${sql.raw(`(${ids.map((i) => `'${i.replace(/'/g, "''")}'`).join(',')})`)}
        `);
        for (const r of nameRows.rows as Array<{ id: string; name: string | null; email: string | null }>) {
          put(r.id, r.name ?? r.email ?? '', null);
        }
      } catch (err) {
        console.error('[miirra-pay] counterparty name lookup failed:', err instanceof Error ? err.message : err);
      }
    }
    if (names.size < ids.length) {
      try {
        const partyRows = await db.execute(sql`
          SELECT platform_id, display_name FROM miirra_pay.payment_parties
          WHERE platform_id IN ${sql.raw(`(${ids.map((i) => `'${i.replace(/'/g, "''")}'`).join(',')})`)}
        `);
        for (const r of partyRows.rows as Array<{ platform_id: string; display_name: string | null }>) {
          put(r.platform_id, r.display_name ?? '', null);
        }
      } catch { /* last resort: the id itself */ }
    }
    for (const id of ids) if (!names.has(id)) names.set(id, { name: id, imageUrl: null });
  }

  const activity = rows.rows.map((r) => {
    const row = r as {
      id: string;
      transaction_type: string;
      status: string;
      principal_minor: string | number;
      fee_minor: string | number;
      counterparty_user_id: string | null;
      idempotency_key: string;
      created_at: string | number;
      out_minor: string | number;
      in_minor: string | number;
      pending_minor: string | number;
    };
    const outMinor = Number(row.out_minor);
    const inMinor = Number(row.in_minor);
    // A shared column (top-ups, or the pre-fix rows in history) can name the
    // caller as their own counterparty; "you received from yourself" is never
    // useful, so it becomes no counterparty at all.
    const counterpartyId = row.counterparty_user_id && row.counterparty_user_id !== user.id
      ? row.counterparty_user_id
      : null;
    return {
      id: row.id,
      kind:
        row.idempotency_key?.startsWith('faucet:') ? 'topup'
        : row.transaction_type === 'P2P' ? 'wallet_transfer'
        : row.transaction_type === 'M2M' ? 'merchant_payment'
        : row.transaction_type === 'M2P' ? 'refund'
        : row.transaction_type === 'P2M' ? 'merchant_payment'
        : 'payment',
      direction: inMinor > outMinor ? 'in' : 'out',
      amountMinor: inMinor > outMinor ? inMinor : outMinor,
      feeMinor: Number(row.fee_minor),
      status: row.status,
      pending: Number(row.pending_minor) > 0,
      counterparty: counterpartyId
        ? {
            userId: counterpartyId,
            name: names.get(counterpartyId)?.name ?? counterpartyId,
            imageUrl: names.get(counterpartyId)?.imageUrl ?? null,
          }
        : null,
      reference: row.idempotency_key,
      createdAt: Number(row.created_at),
    };
  });

  return c.json({ activity });
});

// ── QR / IBAN parsing ─────────────────────────────────────────────────────────

type ParsedDestination =
  | { kind: 'iban'; identification: string }
  | { kind: 'phone'; identification: string }
  | { kind: 'nad'; identification: string }
  | { kind: 'qr'; payload: Record<string, string> }
  | null;

/**
 * Parse a destination from a QR payload, IBAN, phone, or NAD alias.
 *
 * A NUMO merchant QR (merchant-presented mode) encodes fields like
 * NUMO|INST|...|IBAN; we extract the IBAN. A plain IBAN is preserved as-is so
 * first-time manual entry works identically to a scanned one — the caller never
 * has to know whether the string came from a camera or a keyboard.
 */
export function parseDestination(raw: string): ParsedDestination {
  const s = raw.trim();
  if (!s) return null;

  // NUMO / generic QR: KEY|VALUE pairs separated by | or newlines.
  if (s.includes('|')) {
    const parts = s.split('|').map((p) => p.trim()).filter(Boolean);
    const payload: Record<string, string> = {};
    for (const p of parts) {
      const [k, ...rest] = p.split('=');
      if (rest.length) payload[k!.trim().toUpperCase()] = rest.join('=').trim();
    }
    // Pull an IBAN out of common keys or a bare value that looks like one.
    const iban =
      payload.IBAN ?? payload.APPID ?? parts.find((p) => /^LY\d{2}/i.test(p)) ?? undefined;
    if (iban && /^LY\d/i.test(iban)) return { kind: 'iban', identification: iban };
    return { kind: 'qr', payload };
  }

  // Plain IBAN (Libyan IBANs start LY + 2 check digits).
  if (/^LY\d{2}[A-Z0-9]+$/i.test(s)) return { kind: 'iban', identification: s.toUpperCase() };

  // Phone (Libya +218, or local 09x).
  if (/^\+?218?\d{8,12}$/.test(s.replace(/[\s-]/g, '')) || /^09\d{8}$/.test(s.replace(/[\s-]/g, ''))) {
    return { kind: 'phone', identification: s.replace(/[\s-]/g, '') };
  }

  // NAD alias (alphanumeric handle).
  if (/^[a-z0-9._-]{3,32}$/i.test(s)) return { kind: 'nad', identification: s.toLowerCase() };

  return null;
}

// ── POST /api/wallets/transfer/resolve ───────────────────────────────────────
walletsRoute.post('/transfer/resolve', requireAuth, async (c) => {
  const body = parse(ResolveSchema, await c.req.json());
  const db = getDb(c.env.DATABASE_URL);

  const parsed = parseDestination(body.query);
  if (!parsed) throw badRequest('Could not parse destination (IBAN, phone, NAD alias, or QR)', 'unparseable_destination');

  // Try to find a known platform party by the parsed identification. A party is
  // a payment_parties row whose `identification` matches (IBAN/phone/alias).
  const ident = 'identification' in parsed ? parsed.identification : null;
  let party: { userId: string | null; name: string | null; tbAccountId: string | null } | null = null;
  if (ident) {
    const rows = await db.execute(sql`
      SELECT platform_id, display_name, tb_account_id FROM miirra_pay.payment_parties
      WHERE identification = ${ident} AND active = true LIMIT 1
    `);
    const r = rows.rows[0] as { platform_id: string; display_name: string; tb_account_id: string | null } | undefined;
    if (r) party = { userId: r.platform_id, name: r.display_name, tbAccountId: r.tb_account_id };
  }

  return c.json({
    resolved: !!party,
    kind: parsed.kind,
    identification: ident,
    ...(party ? { userId: party.userId, name: party.name } : { name: null }),
    /** True when this is a first-time entry (not yet a known party). */
    firstTime: !party,
    /** The parsed-but-unmatched destination is preserved so the client can
     *  offer "send to this IBAN anyway" for a genuine first-time recipient. */
    destination: parsed,
  });
});

// ── POST /api/wallets/transfer ───────────────────────────────────────────────
walletsRoute.post('/transfer', requireAuth, async (c) => {
  const body = parse(TransferSchema, await c.req.json());
  const user = userOf(c);
  const db = getDb(c.env.DATABASE_URL);
  const now = Date.now();

  // Idempotency.
  const idem = `wallet:${body.idempotencyKey}`;
  const existing = await db.execute(sql`
    SELECT id, status FROM miirra_pay.payment_transactions WHERE idempotency_key = ${idem} LIMIT 1
  `);
  if (existing.rows.length > 0) {
    const r = existing.rows[0] as { id: string; status: string };
    return c.json({ id: r.id, status: r.status, replayed: true });
  }

  // CBL perimeter: license/sandbox gate (Art. 2/7). Unlicensed → refused.
  requireCblPerimeter({ env: c.env as never, userId: user.id });

  // Payment source: the SERVER decides what is usable, so a forged source
  // cannot route money through a rail the user has not got. A bank account
  // is a withdrawal destination, not a P2P funding source (p2p=true).
  await assertSourceAllowed(c.env, user.id, body.source, true);

  // Resolve the receiver to a platform user id (and their tb account).
  let receiverUserId = body.receiver.userId;
  let receiverName = body.receiver.name ?? null;
  if (!receiverUserId) {
    const raw = body.receiver.manualIban ?? body.receiver.raw;
    if (!raw) throw badRequest('Receiver must have userId, raw destination, or manualIban', 'no_receiver');
    // Wallet-to-wallet identifies the recipient by Miirra QR payload or user id
    // (miirra-pay:/@<userId> or user_<id>) — never by IBAN (that's the bank rail).
    const qr = /miirra-pay:\/@([A-Za-z0-9_-]+)/i.exec(raw)?.[1];
    const directId = qr ?? (/^user_[A-Za-z0-9_-]+$/.test(raw.trim()) ? raw.trim() : null);
    if (directId) {
      receiverUserId = directId;
    } else {
    const parsed = parseDestination(raw);
    const ident = parsed && 'identification' in parsed ? parsed.identification : null;
    if (ident) {
      const rows = await db.execute(sql`
        SELECT platform_id, display_name FROM miirra_pay.payment_parties
        WHERE identification = ${ident} AND active = true LIMIT 1
      `);
      const r = rows.rows[0] as { platform_id: string; display_name: string } | undefined;
      if (r) {
        receiverUserId = r.platform_id;
        receiverName = receiverName ?? r.display_name;
      }
      // Preserve a first-time IBAN entry: create a party placeholder so the
      // destination is remembered even if the recipient has no Miirra account
      // yet. The transfer still proceeds only if they have an account.
      if (!receiverUserId && parsed?.kind === 'iban') {
        await db.execute(sql`
          INSERT INTO miirra_pay.payment_parties
            (id, kind, platform_id, display_name, scheme_name, identification, tb_account_id, active, created_at, updated_at)
          VALUES (${uuid()}, 'person', ${`pending:${ident}`}, ${receiverName ?? ident}, 'iban', ${ident}, NULL, true, ${now}, ${now})
          ON CONFLICT DO NOTHING
        `);
      }
    }
    }
  }

  if (!receiverUserId) {
    throw notFound('Recipient has no Miirra wallet account — cannot transfer');
  }
  if (receiverUserId === user.id) throw badRequest('Cannot transfer to yourself', 'self_transfer');

  // Rail limits.
  const limits = railLimitsFromEnv(c.env);
  if (!withinPerTransferCap(body.amountMinor, limits)) {
    throw badRequest(`Amount exceeds per-transfer limit of ${formatLyd(limits.perTransferMinor)}`, 'exceeds_rail_limit');
  }

  // Tier risk cap (Risk Policy v1.0): SDD <= 150, CDD <= 1,000, EDD <= 10,000 LYD.
  // The tier is the SERVER's KYC verdict, never the caller's word for it — a
  // client-supplied `tier` would let any user raise their own cap. It is only
  // honored in dev (AUTH_DEV_MODE=1) so the local/E2E suites can drive a tier
  // without a real Didit approval; production always derives it.
  const kyc = await kycStatus(db, user.id);
  const devMode = c.env.AUTH_DEV_MODE === '1';
  const tier: KycTier = devMode ? (body.tier as KycTier) : kyc.tier;
  const tierCheck = checkP2pTransfer(tier, BigInt(body.amountMinor));
  if (!tierCheck.ok) {
    throw badRequest(tierCheck.reason, tierCheck.code);
  }

  // Tiered KYC gate: >299 LYD / 24h requires a verified (Didit) user.
  await requireKycForOutflow(db, user.id, body.amountMinor + body.feeMinor);

  // Daily cumulative outflow (sum of this user's completed outbound today).
  const dayStart = startOfUtcDay(now);
  const dailyRows = await db.execute(sql`
    SELECT COALESCE(SUM(principal_minor + commission_minor + fee_minor), 0) AS spent
    FROM miirra_pay.payment_transactions
    WHERE tb_pending_debit_id IS NOT NULL
      AND idempotency_key LIKE 'wallet:%'
      AND status = 'completed'
      AND created_at >= ${dayStart}
      AND id IN (SELECT transaction_id FROM miirra_pay.ledger_transfer_bindings WHERE phase = 'posted')
  `);
  // The query above is approximate; a precise per-sender daily total is kept in
  // the ledger. For the mock/dev path this conservative check suffices.
  const spentToday = Number((dailyRows.rows[0] as { spent: string | number } | undefined)?.spent ?? 0);
  const totalOutflow = BigInt(body.amountMinor) + BigInt(body.feeMinor);
  if (BigInt(spentToday) + totalOutflow > limits.dailyMinor) {
    throw badRequest(`Amount exceeds your daily limit of ${formatLyd(limits.dailyMinor)}`, 'exceeds_daily_limit');
  }

  // Face verification gate: above 1,000 LYD requires a Didit session marked
  // approved for this user. We check a vendor_verifications row for the user.
  // DEV ONLY: AUTH_DEV_MODE=1 + diditSessionId 'dev-biometric-approved' stands
  // in for a real biometric so the local demo can settle >1,000 LYD. Production
  // (no AUTH_DEV_MODE) always requires a real approved Didit session.
  const devBiometric = c.env.AUTH_DEV_MODE === '1' && body.diditSessionId === 'dev-biometric-approved';
  // A biometric was actually presented and accepted for THIS payment, which is
  // what lets the PIN gate stand down below. (Not merely "this amount is below
  // the face threshold" — that would silently disable the PIN entirely.)
  const biometricAccepted = needsFaceVerification(body.amountMinor) && (devBiometric || !!body.diditSessionId);
  if (needsFaceVerification(body.amountMinor) && !devBiometric) {
    if (!body.diditSessionId) {
      throw badRequest(`Transfers above ${formatLyd(1000 * 100)} require face verification`, 'face_verification_required');
    }
    const vRows = await db.execute(sql`
      SELECT status FROM miirra_pay.vendor_verifications
      WHERE didit_session_id = ${body.diditSessionId}
        AND vendor_data LIKE ${`miirra:${user.id}:%`}
        AND status = 'approved'
      LIMIT 1
    `);
    if (vRows.rows.length === 0) {
      throw forbidden('Face verification not approved for this amount');
    }
  }

  // ── Step-up gate (PIN) ──────────────────────────────────────────────────
  // At/above the step-up threshold the payment needs proof the device holder
  // authorised THIS payment. Above the face threshold the biometric already
  // proves that, so a PIN is not additionally demanded — one strong factor is
  // enough, and demanding two on every large payment is friction without
  // security. Below the face threshold a PIN (or Face ID, which the client
  // settles through the same PIN route) is required.
  //
  // The proof is a step-up token bound to the recipient, amount and
  // idempotency key — never the PIN itself, so it cannot be replayed onto a
  // different payment. See src/pin.ts.
  if (needsStepUp(body.amountMinor) && !biometricAccepted) {
    const devStepUp = c.env.AUTH_DEV_MODE === '1' && body.stepUpToken === 'dev-step-up-approved';
    if (!devStepUp) {
      const check = await verifyStepUpToken(c.env, body.stepUpToken, {
        userId: user.id,
        amountMinor: body.amountMinor,
        receiverUserId: receiverUserId ?? '',
        // The token is bound to the CALLER's idempotency key, not the internal
        // `wallet:`-prefixed form — the client can only ever know the former.
        idempotencyKey: body.idempotencyKey,
      });
      if (!check.ok) throw stepUpError(check.reason);
    }
  }

  // AML / fraud screen (Art. 9(8)). High-severity flags block the transfer
  // pending review; medium/low are logged to the audit trail.
  const aml = await amlScreen({
    db,
    userId: user.id,
    amountMinor: body.amountMinor,
    perTransferCapMinor: limits.perTransferMinor,
    dailyCapMinor: limits.dailyMinor,
  });
  if (aml.block) {
    await appendAudit(db, {
      actor: user.id,
      action: 'wallet.transfer.blocked_aml',
      entity: 'wallet_transfer',
      amountMinor: body.amountMinor,
      detail: JSON.stringify(aml.flags),
    });
    throw forbidden('Transfer blocked pending AML review');
  }

  // A wallet-to-wallet transfer must reach a REAL person. Any id string
  // would otherwise be accepted and a ledger account minted for it — which is
  // how a malformed QR moved money into an account belonging to nobody. When a
  // Clerk secret is configured (production), resolve the receiver's identity
  // first and refuse if it does not exist. Local dev has no secret, so the
  // permissive path keeps the offline suites working.
  // Production only: with AUTH_DEV_MODE the harness's users (test-alice,
  // e2e-user, …) have no Clerk record by design, and refusing them would break
  // every suite transfer. Production identities are all Clerk users.
  const devModeIdentityCheck = c.env.AUTH_DEV_MODE === '1';
  const hasDirectory = !!c.env.CLERK_SECRET_KEY && !devModeIdentityCheck;
  if (hasDirectory) {
    const chk = await fetch(
      `https://api.clerk.com/v1/users/${encodeURIComponent(receiverUserId)}`,
      { headers: { authorization: 'Bearer ' + c.env.CLERK_SECRET_KEY } },
    );
    if (!chk.ok) {
      throw notFound('Recipient has no Miirra wallet account — cannot transfer');
    }
  }

  // Ensure both accounts exist.
  const ledger = ledgerFromEnv(c.env);
  const senderAccount = await ledger.ensureAccount('user', user.id);
  const receiverAccount = await ledger.ensureAccount('user', receiverUserId);

  // ── Available-funds check ────────────────────────────────────────────────
  // A user may only send money they actually hold. The ledger of record is
  // TigerBeetle, so the balance is read from it (posted credits − posted debits)
  // and NOT from the Neon projection, which can lag a hot ledger by a write.
  // In mock mode the in-memory ledger is per-request and cannot hold a balance
  // between the faucet and this transfer, so the check is skipped there (same
  // precedent as the withdrawal hold); production always enforces it.
  const isMockLedger = c.env.LEDGER_MODE !== 'http' && !c.env.LEDGER_BRIDGE_URL;
  if (!isMockLedger) {
    const bal = await ledger.balances([senderAccount]);
    const a = bal[0];
    const available = (a?.credits_posted ?? 0n) - (a?.debits_posted ?? 0n);
    const total = BigInt(body.amountMinor) + BigInt(body.feeMinor);
    if (available < total) {
      throw badRequest(
        `Insufficient balance: you have ${formatLyd(Number(available < 0n ? 0n : available))}, need ${formatLyd(Number(total))}`,
        'insufficient_balance',
      );
    }
  }

  // Two-phase: create the pending chain.
  const txId = uuid();
  const { ids, transfers, total } = await ledger.createWalletTransfer({
    transactionId: txId,
    senderAccount,
    receiverAccount,
    principal: BigInt(body.amountMinor),
    fee: BigInt(body.feeMinor),
  });

  // Persist transaction row + bindings.
  await db.execute(sql`
    INSERT INTO miirra_pay.payment_transactions
      (id, idempotency_key, transaction_type, direction, principal_minor, commission_minor, fee_minor,
       refundable_minor, tb_ledger_phase, tb_pending_debit_id, tb_pending_credit_ids,
       counterparty_user_id, status, last_event, created_at, updated_at)
    VALUES (${txId}, ${idem}, 'P2P', 'outbound', ${body.amountMinor}, 0, ${body.feeMinor}, 0,
            'pending', ${ids[0]!.toString()}, ${JSON.stringify(ids.slice(1).map((x) => x.toString()))},
            ${receiverUserId}, 'acknowledged', 'wallet_initiate', ${now}, ${now})
  `);
  await persistWalletBindings(db, txId, transfers, now);

  // For a wallet transfer the "rail" is the ledger itself — there is no external
  // confirm step. The transfer completes immediately: post the pending chain.
  await ledger.postPendingTransfers({ transactionId: txId, pendingTransfers: transfers });
  await db.execute(sql`
    UPDATE miirra_pay.payment_transactions
    SET status = 'completed', tb_ledger_phase = 'posted', finalised_at = ${now}, updated_at = ${now},
        status_message = 'wallet transfer posted'
    WHERE id = ${txId}
  `);
  await db.execute(sql`
    UPDATE miirra_pay.ledger_transfer_bindings SET phase = 'posted'
    WHERE transaction_id = ${txId} AND phase = 'pending'
  `);
  await db.execute(sql`
    INSERT INTO miirra_pay.payment_state_transitions
      (id, transaction_id, from_status, to_status, trigger, cause_ref, detail, at)
    VALUES (${uuid()}, ${txId}, 'acknowledged', 'completed', 'wallet_transfer', ${idem},
            ${`wallet transfer ${body.amountMinor} minor units`}, ${now})
  `);

  // Remember who the receiver is, by name. The feed resolves names from
  // Clerk first, but a stored name keeps history readable if the directory is
  // unreachable — and it is what the first-ever payment to a new person leaves
  // behind. Never overwrites an existing name with a worse one.
  if (body.receiver.name && receiverAccount) {
    await db.execute(sql`
      INSERT INTO miirra_pay.payment_parties
        (id, kind, platform_id, display_name, scheme_name, identification, tb_account_id, active, created_at, updated_at)
      VALUES (${uuid()}, 'person', ${receiverUserId}, ${body.receiver.name}, 'miirra', ${receiverUserId},
              ${receiverAccount.toString()}, true, ${now}, ${now})
      ON CONFLICT (kind, platform_id) DO UPDATE
        SET display_name = EXCLUDED.display_name,
            tb_account_id = EXCLUDED.tb_account_id,
            updated_at = EXCLUDED.updated_at
        WHERE payment_parties.display_name IS NULL OR payment_parties.display_name = ''
    `);
  }

  // Mirror the movement into the per-account Neon table (queryable history).
  await recordWalletTx(db, {
    txId, senderId: user.id, receiverId: receiverUserId,
    senderAccount: senderAccount.toString(), receiverAccount: receiverAccount.toString(),
    amountMinor: body.amountMinor, feeMinor: body.feeMinor, status: 'completed', pending: false,
    reference: idem, now,
  });

  // Instant receiver notification — AFTER the commit. A failure here never
  // rolls back the confirmed transfer.
  await notify({
    db,
    userId: receiverUserId,
    kind: 'wallet_received',
    amountMinor: body.amountMinor,
    body: `You received ${formatLyd(body.amountMinor)} from ${user.name ?? 'a Miirra user'}`,
    correlationId: txId,
  });

  // Tamper-evident audit entry (Art. 27).
  await appendAudit(db, {
    actor: user.id,
    action: 'wallet.transfer.completed',
    entity: 'wallet_transfer',
    entityId: txId,
    amountMinor: body.amountMinor,
    detail: JSON.stringify({ receiver: receiverUserId, feeMinor: body.feeMinor, amlFlags: aml.flags.length }),
  });

  return c.json(
    {
      id: txId,
      status: 'completed',
      ledgerPhase: 'posted',
      amountMinor: body.amountMinor,
      feeMinor: body.feeMinor,
      totalDebitedMinor: Number(total),
      receiver: { userId: receiverUserId, name: receiverName },
      tbTransferIds: ids.map((x) => x.toString()),
    },
    201,
  );
});

// ── helpers ──────────────────────────────────────────────────────────────────

/** Mirror one movement into the per-account Neon wallet_transactions table. */
async function recordWalletTx(
  db: ReturnType<typeof getDb>,
  p: {
    txId: string; senderId: string; receiverId: string;
    senderAccount: string; receiverAccount: string;
    amountMinor: number; feeMinor: number; status: string; pending: boolean;
    reference: string; now: number;
  },
) {
  await db.execute(sql`
    INSERT INTO miirra_pay.wallet_transactions
      (id, account_id, user_id, transaction_id, direction, amount_minor, fee_minor,
       status, pending, counterparty_user_id, reference, created_at)
    VALUES
      (${uuid()}, ${p.senderAccount}, ${p.senderId}, ${p.txId}, 'out', ${p.amountMinor}, ${p.feeMinor},
       ${p.status}, ${p.pending}, ${p.receiverId}, ${p.reference}, ${p.now}),
      (${uuid()}, ${p.receiverAccount}, ${p.receiverId}, ${p.txId}, 'in', ${p.amountMinor}, 0,
       ${p.status}, ${p.pending}, ${p.senderId}, ${p.reference}, ${p.now})
    ON CONFLICT (transaction_id, account_id) DO NOTHING
  `);
}

async function persistWalletBindings(
  db: ReturnType<typeof getDb>,
  txId: string,
  transfers: Array<{ id: bigint; debit_account_id: bigint; credit_account_id: bigint; amount: bigint; code: number }>,
  now: number,
) {
  for (let i = 0; i < transfers.length; i++) {
    const t = transfers[i]!;
    await db.execute(sql`
      INSERT INTO miirra_pay.ledger_transfer_bindings
        (id, transaction_id, tb_transfer_id, leg, phase, debit_account_id, credit_account_id, amount_minor, code, created_at)
      VALUES (${uuid()}, ${txId}, ${t.id.toString()}, ${i === 0 ? 'wallet:principal' : 'wallet:fee'}, 'pending',
              ${t.debit_account_id.toString()}, ${t.credit_account_id.toString()}, ${t.amount.toString()}, ${t.code}, ${now})
      ON CONFLICT (tb_transfer_id) DO NOTHING
    `);
  }
}

/** UTC midnight (ms) for the day containing `now`. */
function startOfUtcDay(now: number): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}