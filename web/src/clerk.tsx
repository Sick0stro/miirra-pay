import React, { useEffect } from 'react';
import { SignIn, useAuth } from '@clerk/react';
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

// Premium Miirra-purple Clerk theme.
const appearance = {
  variables: { colorPrimary: '#6d5efc' },
  elements: {
    rootBox: 'mx-auto w-full',
    card: 'bg-white/10 backdrop-blur-xl border border-white/25 rounded-[24px] text-white shadow-2xl',
    headerTitle: 'text-white text-[22px] font-bold',
    headerSubtitle: 'text-white/70',
    formFieldLabel: 'text-white/80',
    formFieldInput: 'bg-white/10 border-white/30 text-white rounded-xl min-h-[44px]',
    formButtonPrimary: 'bg-white text-[#4f46e5] rounded-full font-bold min-h-[44px]',
    socialButtonsBlockButton: 'bg-white/10 border-white/25 text-white rounded-full min-h-[44px]',
    footer: 'bg-transparent',
    footerAction: 'text-white/80',
    footerActionText: 'text-white/70',
    dividerLine: 'bg-white/20',
    dividerText: 'text-white/60',
    formFieldSuccessText: 'text-emerald-200',
    formFieldErrorText: 'text-red-200',
    alertText: 'text-red-200',
    identityPreviewText: 'text-white/80',
    formFieldInputShowPasswordButton: 'text-white/70',
  },
} as any;

export function ClerkGate() {
  return <ClerkInner />;
}

function ClerkInner() {
  const { isSignedIn, getToken } = useAuth();
  const { signIn, lang } = useApp();
  const ar = lang === 'ar';

  // Keep the document language/direction in step with the app on the auth
  // screen (the app shell isn't mounted yet, so nothing else sets it).
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = ar ? 'rtl' : 'ltr';
  }, [lang, ar]);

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
        <SignIn routing="hash" appearance={appearance} fallbackRedirectUrl="/" />
      </div>
    </div>
  );
}