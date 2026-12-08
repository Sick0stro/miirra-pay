// Sign-in staleness guard for the Clerk auth screen.
//
// Pure logic, no React and no Clerk imports, so it can be unit-tested directly.
//
// Symptom this fixes: on the "Check your phone" step, users intermittently hit
// Clerk's "Update operations are not allowed on older sign ins" and had to
// refresh the page by hand to continue. Clerk raises it when the active SignIn
// attempt is mutated after a NEWER attempt was initialised or the old one
// expired (returning from the background, an iOS Safari back/forward-cache
// restore, a re-render, or another tab/redirect). There is no way to recover
// that attempt in place — the only fix is a fresh one — so the gate remounts
// Clerk's <SignIn>, and Clerk starts a brand-new attempt (identifier +
// prepareFirstFactor) on its own.

/** Matches Clerk's refusal to mutate a superseded/expired attempt. */
export const STALE_SIGN_IN_MESSAGE = /older sign ins/i;

/** Clerk error codes that describe a sign-in attempt that cannot be updated. */
const STALE_SIGN_IN_CODES = new Set([
  'sign_in_stale',
  'sign_in_expired',
  'sign_in_abandoned',
  'sign_in_attempt_stale',
]);

/** How long the page may sit in the background before the attempt is treated
 *  as stale on resume (iOS Safari can freeze a page without unloading it). */
export const RESUME_RESTART_MS = 60_000;

/** Field keys `useSignIn()` reports errors on. */
const ERROR_FIELDS = ['identifier', 'password', 'code'] as const;

type AnyError = { code?: unknown; message?: unknown; longMessage?: unknown } | null | undefined;

function looksStale(e: AnyError): boolean {
  if (!e) return false;
  const code = String(e.code ?? '');
  if (STALE_SIGN_IN_CODES.has(code)) return true;
  const text = `${e.message ?? ''} ${e.longMessage ?? ''}`;
  return STALE_SIGN_IN_MESSAGE.test(text);
}

/**
 * True when the last sign-in fetch failed because the attempt it touched is no
 * longer the active one. Accepts the `errors` object from Clerk's `useSignIn()`
 * (global errors plus the per-field errors) and tolerates null/undefined.
 */
export function isStaleSignInError(errors: unknown): boolean {
  if (!errors || typeof errors !== 'object') return false;
  const errs = errors as Record<string, unknown>;
  const global = errs.global;
  if (Array.isArray(global) && global.some(looksStale)) return true;
  for (const field of ERROR_FIELDS) {
    if (looksStale(errs[field] as AnyError)) return true;
  }
  return false;
}

/** A stable signature for an errors object, so one failure is only handled once. */
export function signInErrorSignature(errors: unknown): string {
  try {
    return JSON.stringify(errors ?? null);
  } catch {
    return String(errors);
  }
}