import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import { sql } from 'drizzle-orm';

import type { AppEnv } from './env';
import { ApiError } from './errors';
import { getDb } from './db';
import { requireAuth } from './auth';
import { userOf } from './auth';
import { paymentsRoute } from './routes/payments';
import { topupsRoute } from './routes/topups';
import { webhooksRoute } from './routes/webhooks';
import { verificationsRoute } from './routes/verifications';
import { diditWebhooksRoute } from './routes/didit-webhooks';
import { walletsRoute } from './routes/wallets';
import { pinRoute } from './routes/pin';
import { withdrawalsRoute } from './routes/withdrawals';
import { complianceRoute } from './routes/compliance';
import { healthRoute } from './routes/health';
import { devRoute } from './routes/dev';
import { myClerkProfile } from './clerk-profile';

/**
 * Miirra Pay — the LYD payments worker.
 *
 * Its own worker (not mounted inside miirra-api) so a payments incident is
 * isolated and its deploy cadence is independent. It shares the Neon cluster
 * (its tables live in the `miirra_pay` schema) and the same Better Auth sessions
 * for identity, but owns the LYPay rail and the TigerBeetle bridge binding.
 *
 * Routes:
 *   POST /api/topups/initiate      initiate a top-up intent → deposit reference
 *   GET  /api/topups               list my top-ups
 *   GET  /api/topups/:id           one top-up
 *   POST /api/payments/initiate    P2P / P2M / M2M initiate (two-phase)
 *   POST /api/payments/confirm     confirm an initiated transfer
 *   POST /api/payments/refund      M2P refund
 *   POST /webhooks/lypay           LYPay inbound events (HMAC-verified)
 *   GET  /health                   liveness
 */

const app = new Hono<AppEnv>();

// CORS: every Miirra client is first-party and authenticates with a bearer
// token, so allowing all origins is safe (same stance as miirra-api).
app.use('*', cors());

// Error shaping: every failure → { error: { code, message } }.
app.onError((err, c) => {
  if (err instanceof ApiError) {
    return c.json({ error: { code: err.code, message: err.message } }, err.status as never);
  }
  if (err instanceof HTTPException) {
    return c.json({ error: { code: 'http_error', message: err.message } }, err.status);
  }
  console.error('[miirra-pay] unhandled:', err instanceof Error ? err.stack ?? err.message : err);
  return c.json({ error: { code: 'internal', message: 'Internal error' } }, 500);
});

// Dependency-aware health (NeonDB + TigerBeetle bridge), no secret exposure.
app.route('/', healthRoute);

// Who am I — proves the auth path works and gives the client its id + account type.
app.get('/v1/me', requireAuth, async (c) => {
  const u = userOf(c);
  let accountType = 'individual';
  let orgId: string | null = null;
  try {
    const db = getDb(c.env.DATABASE_URL);
    const r = await db.execute(sql`SELECT account_type, org_id FROM miirra_pay.wallet_profiles WHERE user_id = ${u.id} LIMIT 1`);
    const row = r.rows[0] as { account_type?: string; org_id?: string | null } | undefined;
    accountType = row?.account_type ?? 'individual';
    orgId = row?.org_id ?? null;
  } catch { /* default */ }

  // The wallet shows the caller's name, photo and security state, so resolve
  // the whole Clerk record rather than the auth layer (which has no name for a
  // phone-only signup).
  const me = await myClerkProfile(c.env, u.id);
  const name = me.name ?? u.name ?? u.email ?? 'Miirra user';
  return c.json({
    id: u.id,
    email: me.email ?? u.email,
    name,
    firstName: me.first,
    lastName: me.last,
    imageUrl: me.imageUrl,
    phone: me.phone,
    phones: me.phones,
    username: me.username,
    emails: me.emails,
    externals: me.externals,
    hasPassword: me.hasPassword,
    hasTwoFactor: me.hasTwoFactor,
    createdAt: me.createdAt,
    accountType,
    orgId,
  });
});

// The webhook routes are mounted at the TOP level (not under /api) because the
// providers call the exact path they were configured with.
app.route('/webhooks', webhooksRoute); // LYPay (CBL)
app.route('/webhooks', diditWebhooksRoute); // Didit (KYC/KYB) → /webhooks/didit

// API routes.
app.route('/api/topups', topupsRoute);
app.route('/api/payments', paymentsRoute);
app.route('/api/verifications', verificationsRoute);
app.route('/api/wallets', walletsRoute);
  app.route('/api/wallets/pin', pinRoute);
app.route('/api/withdrawals', withdrawalsRoute);
app.route('/api/compliance', complianceRoute);

// Dev-only helpers (faucet for test accounts). 403 unless AUTH_DEV_MODE=1.
app.route('/api/dev', devRoute);

// ── SPA fallback ────────────────────────────────────────────────────────────
// The React app (web/dist) is served from the ASSETS binding. Requests that
// reach the Worker (i.e. not a static asset) and are not an API/webhook/health
// route get index.html, so client-side routes like /app or /pay resolve.
app.all('*', async (c) => {
  const p = new URL(c.req.url).pathname;
  if (p.startsWith('/api') || p.startsWith('/webhooks') || p.startsWith('/v1') || p === '/health') {
    return c.notFound();
  }
  const url = new URL('/index.html', c.req.url);
  return c.env.ASSETS.fetch(new Request(url, c.req.raw));
});

export default app;