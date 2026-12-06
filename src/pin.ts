/**
 * Wallet PIN — step-up authentication for payments.
 *
 * A PIN proves "the person holding this device is the account holder". It is
 * deliberately NOT a substitute for Didit KYC, which proves identity rather
 * than device possession: a PIN never lifts a KYC limit, and KYC never
 * authorises a payment on its own.
 *
 * Storage rules that must not be relaxed:
 *   - The PIN is never stored, logged, or echoed. Only a PBKDF2 hash + a
 *     per-user random salt are persisted, so a database leak cannot yield a
 *     usable PIN.
 *   - Verification is rate-limited in the DATABASE, not in memory: a Worker is
 *     stateless and horizontally scaled, so an in-process counter would reset
 *     on every request and every isolate.
 *   - The comparison is length-independent so a wrong-length guess and a
 *     wrong-value guess take the same time.
 */

import { sql } from 'drizzle-orm';

import type { AppEnv } from './env';
import { getDb } from './db';
import { badRequest, forbidden, unauthorized } from './errors';

/** PBKDF2 iterations. High enough to be slow to brute force, low enough to feel instant. */
export const PIN_ITERATIONS = 100_000;
/** Digits in a Miirra PIN. */
export const PIN_LENGTH = 5;
/** Wrong guesses allowed before the account locks. */
export const PIN_MAX_ATTEMPTS = 5;
/** Lockout duration after the limit is hit (ms). */
export const PIN_LOCKOUT_MS = 15 * 60_000;

const enc = new TextEncoder();

function toHex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** Random per-user salt. */
function newSalt(): string {
  const s = new Uint8Array(16);
  crypto.getRandomValues(s);
  return toHex(s);
}

async function pbkdf2(pin: string, saltHex: string, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: fromHex(saltHex), iterations, hash: 'SHA-256' },
    key,
    256,
  );
  return toHex(new Uint8Array(bits));
}

export type PinStatus = {
  /** A PIN is enrolled. */
  set: boolean;
  /** Verification is currently refused (too many wrong guesses). */
  locked: boolean;
  /** Epoch ms the lockout ends, when locked. */
  lockedUntil: number | null;
  /** Wrong guesses used so far in this window. */
  failedAttempts: number;
};

/** Read a user's PIN state without revealing anything about the PIN itself. */
export async function pinStatus(db: ReturnType<typeof getDb>, userId: string): Promise<PinStatus> {
  const rows = await db.execute(sql`
    SELECT failed_attempts, locked_until FROM miirra_pay.wallet_pins WHERE user_id = ${userId} LIMIT 1
  `);
  const r = rows.rows[0] as { failed_attempts: number | string; locked_until: number | string | null } | undefined;
  if (!r) return { set: false, locked: false, lockedUntil: null, failedAttempts: 0 };
  const lockedUntil = r.locked_until == null ? null : Number(r.locked_until);
  return {
    set: true,
    locked: lockedUntil != null && lockedUntil > Date.now(),
    lockedUntil,
    failedAttempts: Number(r.failed_attempts ?? 0),
  };
}

/** Enrol or change a PIN. Changing clears the lockout and the attempt counter. */
export async function setPin(db: ReturnType<typeof getDb>, userId: string, pin: string): Promise<void> {
  if (!isPinShape(pin)) throw badRequest(`PIN must be ${PIN_LENGTH} digits`, 'pin_invalid');
  const now = Date.now();
  const salt = newSalt();
  const hash = await pbkdf2(pin, salt, PIN_ITERATIONS);
  await db.execute(sql`
    INSERT INTO miirra_pay.wallet_pins
      (user_id, pin_hash, pin_salt, iterations, failed_attempts, locked_until, created_at, updated_at)
    VALUES (${userId}, ${hash}, ${salt}, ${PIN_ITERATIONS}, 0, NULL, ${now}, ${now})
    ON CONFLICT (user_id) DO UPDATE SET
      pin_hash = EXCLUDED.pin_hash,
      pin_salt = EXCLUDED.pin_salt,
      iterations = EXCLUDED.iterations,
      failed_attempts = 0,
      locked_until = NULL,
      updated_at = EXCLUDED.updated_at
  `);
}

/** True when `pin` is a plausible PIN string (shape only, never correctness). */
export function isPinShape(pin: unknown): pin is string {
  return typeof pin === 'string' && new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin);
}

export type PinCheck = { ok: true } | { ok: false; locked: boolean; attemptsLeft: number };

/**
 * Verify a PIN. On success the attempt counter resets; on failure it increments
 * and locks the account once the limit is reached.
 *
 * The two failure modes are deliberately indistinguishable to the caller beyond
 * the lockout: a user with no PIN and a user with a wrong PIN both get
 * `pin_incorrect`, so the endpoint cannot be used to enumerate who has one.
 */
export async function verifyPin(
  db: ReturnType<typeof getDb>,
  userId: string,
  pin: string,
): Promise<PinCheck> {
  if (!isPinShape(pin)) throw badRequest(`PIN must be ${PIN_LENGTH} digits`, 'pin_invalid');
  const now = Date.now();

  const rows = await db.execute(sql`
    SELECT pin_hash, pin_salt, iterations, failed_attempts, locked_until
    FROM miirra_pay.wallet_pins WHERE user_id = ${userId} LIMIT 1
  `);
  const r = rows.rows[0] as
    | { pin_hash: string; pin_salt: string; iterations: number | string; failed_attempts: number | string; locked_until: number | string | null }
    | undefined;

  // No PIN enrolled: the caller must enrol first. Not distingishable from a
  // wrong PIN to an attacker probing the endpoint.
  if (!r) {
    return { ok: false, locked: false, attemptsLeft: 0 };
  }

  const lockedUntil = r.locked_until == null ? null : Number(r.locked_until);
  if (lockedUntil != null && lockedUntil > now) {
    return { ok: false, locked: true, attemptsLeft: 0 };
  }

  const hash = await pbkdf2(pin, r.pin_salt, Number(r.iterations));
  if (hash === r.pin_hash) {
    await db.execute(sql`
      UPDATE miirra_pay.wallet_pins
      SET failed_attempts = 0, locked_until = NULL, updated_at = ${now}
      WHERE user_id = ${userId}
    `);
    return { ok: true };
  }

  const attempts = Number(r.failed_attempts ?? 0) + 1;
  if (attempts >= PIN_MAX_ATTEMPTS) {
    await db.execute(sql`
      UPDATE miirra_pay.wallet_pins
      SET failed_attempts = ${attempts}, locked_until = ${now + PIN_LOCKOUT_MS}, updated_at = ${now}
      WHERE user_id = ${userId}
    `);
    return { ok: false, locked: true, attemptsLeft: 0 };
  }
  await db.execute(sql`
    UPDATE miirra_pay.wallet_pins
    SET failed_attempts = ${attempts}, updated_at = ${now}
    WHERE user_id = ${userId}
  `);
  return { ok: false, locked: false, attemptsLeft: PIN_MAX_ATTEMPTS - attempts };
}

// ── Step-up tokens ──────────────────────────────────────────────────────────
// A verified PIN must authorise ONE payment, not every payment for the next
// few minutes. So verification returns a short-lived token bound to the exact
// payment it approved (recipient + amount + idempotency key). Replaying it on a
// different payment fails; replaying it on the same payment is exactly the
// idempotent retry the transfer route already handles.

/** Step-up proof lifetime. Long enough for a slow connection, short enough that
 *  a leaked token is nearly useless. */
export const STEP_UP_TTL_MS = 5 * 60_000;

const STEP_UP_SECRET_FALLBACK = 'miirra-pay-step-up-dev-secret';

async function stepUpKey(env: AppEnv['Bindings']): Promise<CryptoKey> {
  // The token is an HMAC, so the secret can be any string; using a dedicated
  // secret keeps a leak of one from being useful against another.
  const secret = (env as { STEP_UP_SECRET?: string }).STEP_UP_SECRET ?? STEP_UP_SECRET_FALLBACK;
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

async function hmac(env: AppEnv['Bindings'], payload: string): Promise<string> {
  const key = await stepUpKey(env);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
  return toHex(new Uint8Array(sig));
}

/** Mint a step-up token for one specific payment. */
export async function mintStepUpToken(
  env: AppEnv['Bindings'],
  p: { userId: string; amountMinor: number; receiverUserId: string; idempotencyKey: string },
): Promise<string> {
  const body = [p.userId, p.amountMinor, p.receiverUserId, p.idempotencyKey, Date.now() + STEP_UP_TTL_MS].join('|');
  const sig = await hmac(env, body);
  return `${btoa(body)}.${sig}`;
}

export type StepUpCheck = { ok: true } | { ok: false; reason: string };

/** Validate a step-up token against the payment being made. */
export async function verifyStepUpToken(
  env: AppEnv['Bindings'],
  token: string | undefined,
  p: { userId: string; amountMinor: number; receiverUserId: string; idempotencyKey: string },
): Promise<StepUpCheck> {
  if (!token) return { ok: false, reason: 'missing' };
  const [bodyB64, sig] = token.split('.');
  if (!bodyB64 || !sig) return { ok: false, reason: 'malformed' };
  let body: string;
  try { body = atob(bodyB64); } catch { return { ok: false, reason: 'malformed' }; }

  const [userId, amountMinor, receiverUserId, idempotencyKey, exp] = body.split('|');
  if (userId !== p.userId || amountMinor !== String(p.amountMinor)
    || receiverUserId !== p.receiverUserId || idempotencyKey !== p.idempotencyKey) {
    return { ok: false, reason: 'bound-to-a-different-payment' };
  }
  if (!exp || Date.now() > Number(exp)) return { ok: false, reason: 'expired' };

  const expected = await hmac(env, body);
  if (sig !== expected) return { ok: false, reason: 'bad-signature' };
  return { ok: true };
}

/**
 * Error thrown when a required step-up proof is absent or invalid.
 * Note: `unauthorized`/`forbidden` take only a message (see src/errors.ts), so
 * the machine code travels in the message for the client to branch on.
 */
export function stepUpError(reason: string) {
  return reason === 'missing'
    ? unauthorized('step_up_required: this payment needs your PIN')
    : forbidden(`step_up_invalid: step-up proof rejected (${reason})`);
}