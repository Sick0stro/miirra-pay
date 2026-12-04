import React, { useEffect, useState } from 'react';
import { SignIn, SignUp, useAuth } from '@clerk/react';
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
 */
type View = 'signin' | 'signup';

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
  const { signIn, lang, setLang } = useApp();
  const ar = lang === 'ar';
  const [view, setView] = useState<View>('signin'); // SIGN IN is the default

  // Apply language + direction on the auth screen (the app shell isn't mounted yet).
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = ar ? 'rtl' : 'ltr';
  }, [lang, ar]);

  useEffect(() => {
    if (!isSignedIn) return;
    let cancelled = false;

    // Mint + STORE a fresh Clerk token. Clerk session JWTs live ~60s, but the
    // API client reads the token from localStorage, so a stale token is what
    // made the app look signed-out every minute. Re-mint on an interval while
    // the Clerk session is live so stored auth stays valid.
    const mint = async () => {
      try {
        const token = await getToken();
        if (token && !cancelled) {
          await signIn(token, '');
          // Persist the account type. Miirra Pay signs consumers up only —
          // organizations arrive with the separate Miirra Business upgrade.
          api.profile({ accountType: 'individual' }).catch(() => {});
        }
      } catch { /* retry next tick */ }
    };

    void mint();
    const id = window.setInterval(mint, 45_000);
    return () => { cancelled = true; window.clearInterval(id); };
  }, [isSignedIn, getToken, signIn]);

  if (isSignedIn) return <div className="auth-screen"><div className="h-10 w-10 spin rounded-full border-2 border-white/30 border-t-white" /></div>;

  return (
    <div className="auth-screen">
      <div className="auth-inner">
        <div className="mb-4 flex justify-end">
          <button onClick={() => setLang(ar ? 'en' : 'ar')} className="rounded-full border border-white/30 bg-white/10 px-3 py-1.5 text-[12px] font-semibold backdrop-blur">
            {ar ? 'English' : 'العربية'}
          </button>
        </div>
        {/* Brand */}
        <div className="mb-8 flex flex-col items-center gap-3 text-center">
          <div className="grid h-14 w-14 place-items-center rounded-2xl border border-white/30 bg-white/15 text-2xl font-black backdrop-blur">M</div>
          <div className="text-lg font-extrabold tracking-tight">Miirra Pay</div>
        </div>

        {view === 'signin' && (
          <>
            <div className="mb-5 text-center">
              <h1 className="text-[26px] font-extrabold leading-tight">{ar ? 'مرحباً بعودتك' : 'Welcome back'}</h1>
              <p className="mt-1 text-[14px] text-white/70">{ar ? 'سجّل الدخول إلى حساب Miirra Pay' : 'Sign in to your Miirra Pay account'}</p>
            </div>
            <SignIn routing="hash" appearance={appearance} fallbackRedirectUrl="/" />
            <div className="mt-6 text-center text-[13px] text-white/70">
              {ar ? 'مستخدم جديد في ميرا؟' : 'New to Miirra?'}{' '}
              <button onClick={() => setView('signup')} className="font-bold text-white underline">{ar ? 'إنشاء حساب' : 'Create an account'}</button>
            </div>
          </>
        )}

        {view === 'signup' && (
          <>
            <button onClick={() => setView('signin')} className="mb-4 text-[13px] font-semibold text-white/70">‹ {ar ? 'رجوع' : 'Back'}</button>
            <div className="mb-5 text-center">
              <h1 className="text-[24px] font-extrabold leading-tight">{ar ? 'أنشئ حسابك' : 'Create your Miirra Pay account'}</h1>
              <p className="mt-1 text-[14px] text-white/70">{ar ? 'محفظة يومية ومدفوعات بكل بساطة' : 'An everyday wallet & payments account'}</p>
            </div>
            <div className="mb-3 flex items-center justify-center">
              <span className="rounded-full bg-white/15 px-3 py-1 text-[12px] font-semibold">{ar ? 'حساب شخصي' : 'Personal account'}</span>
            </div>
            <SignUp routing="hash" appearance={appearance} fallbackRedirectUrl="/" />
            <p className="mt-4 text-center text-[12px] text-white/60">{ar ? 'حسابات الأعمال تأتي لاحقاً عبر Miirra Business.' : 'Business accounts come later via Miirra Business.'}</p>
          </>
        )}
      </div>
    </div>
  );
}