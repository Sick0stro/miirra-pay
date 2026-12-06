import { useEffect, useRef } from 'react';
import { useAuth, useUser } from '@clerk/react';
import { useApp } from './store';
import { clerkConfigured } from './clerk';
import { getDevUser } from './lib';

/**
 * Identity + session keeping.
 *
 * ROOT CAUSES THIS FIXES
 * ----------------------
 * 1. The wallet showed "Miirra user" / "M" initials even for a fully signed-in
 *    Clerk user. The name came from `GET /v1/me`, which asks Clerk's BACKEND
 *    API using `CLERK_SECRET_KEY`. That key is scoped to one Clerk instance —
 *    a user on another instance resolves to nothing, so the wallet fell back to
 *    the generic placeholder. Clerk already hands the browser the full profile
 *    via `useUser()`, so read it THERE first and never depend on the backend
 *    key for the caller's own identity.
 *
 * 2. "Invalid or expired session" on Activity while signed in. The token-refresh
 *    interval lived inside `<ClerkGate>`, which UNMOUNTS the moment `authed`
 *    flips true (the Shell replaces it). The cleanup cleared the interval, the
 *    ~60s Clerk JWT expired, and every subsequent call 401'd. The keeper now
 *    mounts with the Shell, so it survives every navigation for the whole
 *    session.
 */

export type Identity = {
  /** Display name: full name → @username → phone → "Miirra user". */
  name: string;
  username: string | null;
  imageUrl: string | null;
  phone: string | null;
};

const FALLBACK = 'Miirra user';

/** The best identity we can build from a signed-in Clerk user. */
export function identityFromUser(u: any): Identity {
  if (!u) return { name: FALLBACK, username: null, imageUrl: null, phone: null };
  const full = [u?.firstName, u?.lastName].filter(Boolean).join(' ').trim();
  const phone = u?.primaryPhoneAddress?.phoneNumber ?? u?.phoneNumbers?.[0]?.phoneNumber ?? null;
  const username = u?.username ?? null;
  return {
    name: full || username || phone || FALLBACK,
    username,
    imageUrl: u?.imageUrl ?? null,
    phone,
  };
}

/**
 * Runs inside the authenticated Shell:
 *   - pushes the Clerk profile into the store (so every screen reads one place)
 *   - keeps the stored bearer token fresh for the whole session
 *
 * Mounted by `<Shell>`, NOT by the auth gate, so it lives as long as the app.
 */
export function useSessionKeeper() {
  const { isSignedIn, getToken, isLoaded } = useAuth();
  const { user } = useUser();
  const { setIdentity, signIn } = useApp();
  const identity = identityFromUser(user);
  const wanted = useRef(identity);

  // Track the latest Clerk profile without re-triggering the mint effect.
  useEffect(() => { wanted.current = identity; }, [identity.name, identity.username, identity.imageUrl, identity.phone]);

  // Apply the profile immediately on every change, even before the first mint.
  useEffect(() => { if (clerkConfigured()) setIdentity(identity); }, [identity.name, identity.username, identity.imageUrl, identity.phone, setIdentity]);

  // Dev mode (no Clerk key): the session is restored straight from localStorage,
  // so the Gate never runs and nothing has set a name. Seed it from the stored
  // dev user id, otherwise the balance-card header renders blank.
  useEffect(() => {
    if (clerkConfigured()) return;
    const dev = getDevUser();
    if (dev) setIdentity({ name: dev, username: dev });
  }, [setIdentity]);

  useEffect(() => {
    if (!clerkConfigured() || !isLoaded || !isSignedIn) return;
    let cancelled = false;

    const mint = async () => {
      try {
        const token = await getToken();
        if (!token || cancelled) return;
        await signIn(token, '');
        // Clerk's own profile wins over the backend's view of it — see the
        // root-cause note above.
        if (!cancelled) setIdentity(wanted.current);
      } catch {
        // A transient mint failure is expected once an hour; the next tick
        // retries. Do NOT sign the user out here.
      }
    };

    void mint();
    // 45s is inside the 60s Clerk JWT lifetime, so the stored token is always
    // valid by a comfortable margin.
    const id = window.setInterval(mint, 45_000);
    return () => { cancelled = true; window.clearInterval(id); };
  }, [isLoaded, isSignedIn, getToken, signIn, setIdentity]);

  return identity;
}

/**
 * Normalise a recipient query for the directory search.
 *
 * A user types `@dar_aldiyafa`, `dar_aldiyafa`, `DAR_ALDIYAFAR`, a full name, a
 * phone, or a user id. Stripping one leading `@` here keeps the server contract
 * simple and the behaviour identical across all four shapes.
 */
export function normalizeQuery(raw: string): string {
  return (raw || '').trim().replace(/^@+/, '').trim();
}