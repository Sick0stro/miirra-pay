import React, { useEffect, useState } from 'react';
import { SignIn, SignUp, CreateOrganization, useAuth, useOrganization } from '@clerk/react';
import { useApp } from './store';

/** True when a Clerk publishable key is configured. */
export function clerkConfigured(): boolean {
  return !!(import.meta as any).env?.VITE_CLERK_PUBLISHABLE_KEY;
}

type Acct = 'individual' | 'organization';
type View = 'signin' | 'choose' | 'signup';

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
  const { organization } = useOrganization();
  const { signIn, lang, setLang } = useApp();
  const ar = lang === 'ar';
  const [view, setView] = useState<View>('signin'); // SIGN IN is the default
  const [acct, setAcct] = useState<Acct | null>(null);

  // Apply language + direction on the auth screen (the app shell isn't mounted yet).
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = ar ? 'rtl' : 'ltr';
  }, [lang, ar]);

  useEffect(() => {
    if (!isSignedIn) return;
    if (acct === 'organization' && !organization) return; // CreateOrganization renders below
    let cancelled = false;
    (async () => {
      try { const token = await getToken(); if (token && !cancelled) await signIn(token, ''); }
      catch { /* retry next render */ }
    })();
    return () => { cancelled = true; };
  }, [isSignedIn, organization, acct, getToken, signIn]);

  if (isSignedIn) {
    if (acct === 'organization' && !organization) {
      return (
        <div className="auth-screen">
          <CreateOrganization routing="hash" afterCreateOrganizationUrl="/" appearance={appearance} />
        </div>
      );
    }
    return <div className="auth-screen"><div className="h-10 w-10 spin rounded-full border-2 border-white/30 border-t-white" /></div>;
  }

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
              <button onClick={() => setView('choose')} className="font-bold text-white underline">{ar ? 'إنشاء حساب' : 'Create an account'}</button>
            </div>
          </>
        )}

        {view === 'choose' && (
          <>
            <button onClick={() => setView('signin')} className="mb-4 text-[13px] font-semibold text-white/70">‹ {ar ? 'رجوع' : 'Back'}</button>
            <div className="mb-5 text-center">
              <h1 className="text-[24px] font-extrabold">{ar ? 'أنشئ حسابك' : 'Create your account'}</h1>
              <p className="mt-1 text-[14px] text-white/70">{ar ? 'اختر نوع الحساب' : 'Choose an account type'}</p>
            </div>
            <div className="space-y-3">
              <button onClick={() => { setAcct('individual'); setView('signup'); }} className="flex w-full items-center gap-4 rounded-2xl border border-white/25 bg-white/10 p-5 text-start backdrop-blur active:bg-white/20">
                <div className="grid h-12 w-12 place-items-center rounded-xl bg-white/20 text-2xl">👤</div>
                <div className="flex-1">
                  <div className="text-[16px] font-bold">{ar ? 'حساب فردي' : 'Individual'}</div>
                  <div className="text-[12px] text-white/70">{ar ? 'محفظة يومية ومدفوعات' : 'Everyday wallet & payments'}</div>
                </div>
                <span className="text-white/60">›</span>
              </button>
              <button onClick={() => { setAcct('organization'); setView('signup'); }} className="flex w-full items-center gap-4 rounded-2xl border border-white/25 bg-white/10 p-5 text-start backdrop-blur active:bg-white/20">
                <div className="grid h-12 w-12 place-items-center rounded-xl bg-white/20 text-2xl">🏢</div>
                <div className="flex-1">
                  <div className="text-[16px] font-bold">{ar ? 'حساب منظمة' : 'Organization'}</div>
                  <div className="text-[12px] text-white/70">{ar ? 'شركات ومتاجر وتجار' : 'Businesses, shops & merchants'}</div>
                </div>
                <span className="text-white/60">›</span>
              </button>
            </div>
          </>
        )}

        {view === 'signup' && acct && (
          <>
            <button onClick={() => setView('choose')} className="mb-4 text-[13px] font-semibold text-white/70">‹ {ar ? 'رجوع' : 'Back'}</button>
            <div className="mb-3 flex items-center justify-center">
              <span className="rounded-full bg-white/15 px-3 py-1 text-[12px] font-semibold">{acct === 'organization' ? (ar ? 'منظمة' : 'Organization') : (ar ? 'فرد' : 'Individual')}</span>
            </div>
            <SignUp routing="hash" appearance={appearance} fallbackRedirectUrl="/" />
          </>
        )}
      </div>
    </div>
  );
}