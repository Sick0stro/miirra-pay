import { Hono } from 'hono';
import { z } from 'zod';
import { sql } from 'drizzle-orm';

import { requireAuth, userOf } from '../auth';
import type { AppEnv } from '../env';
import { badRequest, forbidden } from '../errors';
import { getDb } from '../db';
import { appendAudit } from '../audit';
import { parse } from '../validate';
import {
  PIN_LENGTH,
  isPinShape,
  pinStatus,
  setPin,
  verifyPin,
  mintStepUpToken,
} from '../pin';

/**
 * PIN routes — enrol, check status, and verify a PIN for ONE payment.
 *
 * `POST /verify` is the only route that consumes a PIN, and it hands back a
 * step-up token bound to that payment (see src/pin.ts). The transfer route
 * accepts the token, never the PIN, so a PIN can never be replayed to authorise
 * a different payment.
 */
export const pinRoute = new Hono<AppEnv>();

const StatusOut = z.object({});

/** GET /api/wallets/pin — does this user have a PIN, and is it locked? */
pinRoute.get('/', requireAuth, async (c) => {
  const db = getDb(c.env.DATABASE_URL);
  const me = userOf(c);
  const s = await pinStatus(db, me.id);
  return c.json({
    set: s.set,
    locked: s.locked,
    lockedUntil: s.lockedUntil,
    failedAttempts: s.failedAttempts,
    length: PIN_LENGTH,
  });
});

const SetSchema = z.object({
  pin: z.string().min(4).max(8),
  /** Required only when changing an existing PIN. */
  currentPin: z.string().min(4).max(8).optional(),
});

/** POST /api/wallets/pin — enrol or change. Requires an existing PIN to change. */
pinRoute.post('/', requireAuth, async (c) => {
  const db = getDb(c.env.DATABASE_URL);
  const me = userOf(c);
  const body = parse(SetSchema, await c.req.json());

  const existing = await pinStatus(db, me.id);
  if (existing.set && !body.currentPin) {
    throw badRequest('Enter your current PIN to change it', 'current_pin_required');
  }
  if (existing.locked) {
    throw badRequest('PIN is locked — wait before changing it', 'pin_locked');
  }
  if (existing.set && body.currentPin) {
    const okPin = await verifyPin(db, me.id, body.currentPin);
    if (!okPin.ok) throw badRequest(okPin.locked ? 'PIN is locked' : 'Current PIN is incorrect', 'current_pin_incorrect');
  }

  await setPin(db, me.id, body.pin);
  await appendAudit(db, {
    actor: me.id,
    action: existing.set ? 'wallet.pin.changed' : 'wallet.pin.set',
    entity: 'wallet_pins',
    entityId: me.id,
    detail: JSON.stringify({ iterations: 100000 }),
  });
  return c.json({ ok: true, set: true }, 201);
});

const VerifySchema = z.object({
  pin: z.string().min(4).max(8),
  /** The payment this PIN authorises. Bound into the token. */
  amountMinor: z.number().int().positive(),
  receiverUserId: z.string().min(1),
  idempotencyKey: z.string().min(8).max(120),
});

/**
 * POST /api/wallets/pin/verify — consume a PIN, get a one-payment token.
 *
 * Deliberately does not reveal whether a PIN exists vs. is wrong beyond the
 * lockout, so it cannot be used to enumerate enrolled users.
 */
pinRoute.post('/verify', requireAuth, async (c) => {
  const db = getDb(c.env.DATABASE_URL);
  const me = userOf(c);
  const body = parse(VerifySchema, await c.req.json());
  if (!isPinShape(body.pin)) throw badRequest(`PIN must be ${PIN_LENGTH} digits`, 'pin_invalid');

  const res = await verifyPin(db, me.id, body.pin);
  if (!res.ok) {
    await appendAudit(db, {
      actor: me.id,
      action: 'wallet.pin.failed',
      entity: 'wallet_pins',
      entityId: me.id,
      amountMinor: body.amountMinor,
      detail: JSON.stringify({ locked: res.locked, attemptsLeft: res.attemptsLeft }),
    });
    if (res.locked) {
      return c.json({
        error: { code: 'pin_locked', message: 'Too many wrong PINs — try again in a few minutes' },
      }, 429);
    }
    return c.json({
      error: { code: 'pin_incorrect', message: 'PIN is incorrect' },
    }, 401);
  }

  const token = await mintStepUpToken(c.env, {
    userId: me.id,
    amountMinor: body.amountMinor,
    receiverUserId: body.receiverUserId,
    idempotencyKey: body.idempotencyKey,
  });
  await appendAudit(db, {
    actor: me.id,
    action: 'wallet.pin.verified',
    entity: 'wallet_pins',
    entityId: me.id,
    amountMinor: body.amountMinor,
    detail: JSON.stringify({ receiver: body.receiverUserId, idem: body.idempotencyKey }),
  });
  return c.json({ stepUpToken: token, expiresInMs: 5 * 60_000 });
});

/**
 * POST /api/wallets/pin/reset — DEV ONLY. Drops the caller's PIN so the local
 * and eval suites can start from a clean state without a 15-minute lockout
 * wait. Gated on AUTH_DEV_MODE so it cannot exist in production, and it only
 * ever affects the caller's own PIN.
 */
pinRoute.post('/reset', requireAuth, async (c) => {
  if ((c.env.AUTH_DEV_MODE as string | undefined) !== '1') {
    throw forbidden('PIN reset is disabled');
  }
  const db = getDb(c.env.DATABASE_URL);
  const me = userOf(c);
  await db.execute(sql`DELETE FROM miirra_pay.wallet_pins WHERE user_id = ${me.id}`);
  await appendAudit(db, {
    actor: me.id,
    action: 'wallet.pin.reset',
    entity: 'wallet_pins',
    entityId: me.id,
  });
  return c.json({ ok: true });
});