import React, { useCallback, useEffect, useRef, useState } from 'react';
import { SignIn, useAuth, useSignIn } from '@clerk/react';
import { isStaleSignInError, signInErrorSignature, RESUME_RESTART_MS } from './signin-guard';
import { api } from './lib';
import { useApp } from './store';

/** True when a Clerk publishable key is configured. */
export function clerkConfigured(): boolean {
  return !!(import.meta as any).env?.VITE_CLERK_PUBLISHABLE_KEY;
}

/**
 * Miirra Pay is CONSUMER-ONLY. Organization / business sign-up is deliberately
 * absent — it is a separate "Miirra Business" upgrade, never a sign-up path
 * here. `wallet_profiles.org_id` still exists in the schema for that upgrade.
 * Note the auth screen no longer carries our own brand block, welcome
 * headings, language pill or "New to Miirra? Create an account" link: Clerk's
 * own components render all of that (its card, headings, OTP steps and its
 * "Don't have an account? Sign up" footer), so our copy only duplicated it.
 */

// Clerk renders its own (light) card, so the only thing worth supplying is the
// brand accent: its primary button then matches the app's blue. The old
// `elements` block styled a dark glass card that Clerk v6 never renders — it
// claimed white-on-transparent text on a surface that is actually white, so it
// was removed rather than left to mislead.
const appearance = {
  variables: { colorPrimary: '#2D62EC' },
} as any;

export function ClerkGate() {
  return <ClerkInner />;
}

function ClerkInner() {
  const { isSignedIn, getToken } = useAuth();
  const { signIn, lang } = useApp();
  const ar = lang === 'ar';

  // Read-only view of the active Clerk sign-in attempt. Clerk's own <SignIn>
  // still owns every interaction; we only watch its result so a stale attempt
  // can be noticed and recovered instead of dead-ending the user.
  const { errors, fetchStatus } = useSignIn();
  // Bumping this key remounts <SignIn>, which makes Clerk start a brand-new
  // attempt (identifier + prepareFirstFactor) rather than mutating the old one.
  const [attemptKey, setAttemptKey] = useState(0);
  const [recovered, setRecovered] = useState(false);
  const handledError = useRef<string | null>(null);
  const restart = useCallback(() => {
    setAttemptKey((k) => k + 1);
    setRecovered(true);
    window.setTimeout(() => setRecovered(false), 4000);
  }, []);

  // Keep the document language/direction in step with the app on the auth
  // screen (the app shell isn't mounted yet, so nothing else sets it).
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = ar ? 'rtl' : 'ltr';
  }, [lang, ar]);

  // 1. Clerk refused to mutate a superseded/expired attempt. There is nothing
  //    to recover in place, so restart the attempt instead of leaving the user
  //    on a dead verification step. Never while a request is in flight (that
  //    would abort a legitimate submission) and only once per distinct error.
  useEffect(() => {
    if (!isStaleSignInError(errors)) { handledError.current = null; return; }
    if (fetchStatus === 'fetching') return;
    const sig = signInErrorSignature(errors);
    if (handledError.current === sig) return;
    handledError.current = sig;
    restart();
  }, [errors, fetchStatus, restart]);

  // 2. Prevent the state that causes it: iOS Safari restores a page from the
  //    back/forward cache with Clerk's in-memory attempt still mounted, and a
  //    long stretch in the background can leave it stale too. Both are the
  //    conditions above, so resume with a clean attempt.
  useEffect(() => {
    let hiddenAt = 0;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt >= RESUME_RESTART_MS) restart();
    };
    // The persisted flag on pageshow is exactly the bfcache case on iOS Safari.
    const onPageShow = (e: PageTransitionEvent) => { if (e.persisted) restart(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [restart]);

  // Sign in ONCE. Token refreshing + identity syncing now live in
  // useSessionKeeper (web/src/identity.ts), which mounts with the Shell and
  // therefore survives navigation — an interval here died the moment the Shell
  // replaced this gate, which is what produced "Invalid or expired session".
  useEffect(() => {
    if (!isSignedIn) return;
    let cancelled = false;
    (async () => {
      try {
        const token = await getToken();
        if (token && !cancelled) {
          await signIn(token, '');
          // Persist the account type. Miirra Pay signs consumers up only —
          // organizations arrive with the separate Miirra Business upgrade.
          api.profile({ accountType: 'individual' }).catch(() => {});
        }
      } catch { /* retry next render */ }
    })();
    return () => { cancelled = true; };
  }, [isSignedIn, getToken, signIn]);

  if (isSignedIn) return <div className="auth-screen"><div className="h-10 w-10 spin rounded-full border-2 border-white/30 border-t-white" /></div>;

  // Clerk owns the auth UI end to end: its own card, headings, OTP steps and its
  // own "Don't have an account? Sign up" footer. We supply only the branded
  // backdrop and the theme, so nothing is duplicated on screen.
  //
  // Only <SignIn> is mounted. Clerk's "Sign up" footer link is its own
  // cross-origin handshake to the Clerk-hosted sign-up page (verified: it lands
  // on shining-cougar-2393.accounts.dev/sign-up with Clerk's full sign-up UI) —
  // so mounting our own <SignUp> as well painted a second card stacked under it
  // for no gain. Note this handshake is only a handshake because pay.miirra.com
  // is not yet a Clerk satellite domain; once it is, Clerk renders the same
  // sign-up in-app with no redirect.
  return (
    <div className="auth-screen">
      <div className="auth-inner">
        <SignIn key={attemptKey} routing="hash" appearance={appearance} fallbackRedirectUrl="/" />
        {recovered && (
          <p role="status" className="mt-4 text-center text-[12px] font-semibold text-ink2">
            {ar ? 'أُعيدت محاولة تسجيل الدخول — أدخل رقمك من جديد.' : 'Sign-in restarted — please re-enter your number.'}
          </p>
        )}
      </div>
    </div>
  );
}