import React, { useEffect, useState } from 'react';
import { AppProvider, useApp } from './store';
import { TabBar, BiometricModal, Toast, Button } from './ui';
import { clerkConfigured, ClerkGate } from './clerk';
import {
  CardHome, ActivityScreen, TopUp, ScanIban, ManageCard, Withdraw, KeypadHome,
  Recipient, Review, Confirm, Receipt, Checkout, RequestScreen, VerifyScreen, AccountScreen,
} from './screens';
import { PinScreen } from './PinScreen';
import { useSessionKeeper } from './identity';
import { PayWithScreen } from './PayWithScreen';
import { ScanQr } from './QrScreen';

// Dev-only gate (no Clerk configured): light, on-brand.
function Gate() {
  const { lang, setLang, signIn, setIdentity } = useApp();
  const [token, setToken] = useState('');
  const [dev, setDev] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!token && !dev) return setErr('Enter a token or dev user id');
    setBusy(true); setErr('');
    try {
      await signIn(token.trim(), dev.trim());
      // Show the dev user id as the display name so the header reads correctly.
      if (dev.trim()) setIdentity({ name: dev.trim(), username: dev.trim() });
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="flex min-h-full items-center justify-center px-6">
      <div className="w-full max-w-[380px] card p-6">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-brand text-lg font-black text-white">M</div>
            <div className="font-extrabold text-ink">Miirra Pay</div>
          </div>
          <button onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')} className="rounded-full border border-line px-3 py-1.5 text-[12px] font-semibold text-ink2">{lang === 'ar' ? 'English' : 'العربية'}</button>
        </div>
        <p className="mb-4 text-[13px] text-ink2">{lang === 'ar' ? 'سجّل الدخول لفتح محفظتك بالدينار الليبي.' : 'Sign in to open your LYD wallet.'}</p>
        <label className="mb-3 block"><span className="mb-1 block text-[12px] font-semibold text-ink2">{lang === 'ar' ? 'رمز الجلسة' : 'Session token'}</span>
          <input value={token} onChange={(e) => setToken(e.target.value)} placeholder="bearer token"
            className="min-h-[44px] w-full rounded-xl border border-line px-3 text-[15px] outline-none placeholder:text-ink3" /></label>
        <label className="mb-4 block"><span className="mb-1 block text-[12px] font-semibold text-ink2">{lang === 'ar' ? 'معرّف مستخدم التطوير' : 'Dev user id'}</span>
          <input value={dev} onChange={(e) => setDev(e.target.value)} placeholder="test-alice"
            className="min-h-[44px] w-full rounded-xl border border-line px-3 text-[15px] outline-none placeholder:text-ink3" /></label>
        <Button onClick={submit} disabled={busy}>{busy ? '…' : (lang === 'ar' ? 'فتح المحفظة' : 'Open wallet')}</Button>
        {err && <div className="mt-3 rounded-xl bg-dangersoft px-3 py-2 text-[13px] font-medium text-danger">{err}</div>}
        <div className="mt-3 text-center text-[11px] text-ink3">test-alice · test-bob · test-carol · test-dina</div>
      </div>
    </div>
  );
}

function Shell() {
  // Keeps the Clerk bearer token fresh for the WHOLE session (the auth gate
  // unmounts, so the old interval there died after ~60s -> "Invalid session").
  useSessionKeeper();
  const { lang, tab, setTab, route, go, demo } = useApp();
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  const screen = (() => {
    if (route === 'home') {
      if (tab === 'card') return <CardHome />;
      if (tab === 'activity') return <ActivityScreen />;
      return <KeypadHome />;
    }
    switch (route) {
      case 'topup': return <TopUp />;
      case 'scanIban': return <ScanIban />;
      case 'manageCard': return <ManageCard />;
      case 'withdraw': return <Withdraw />;
      case 'scanQr': return <ScanQr />;
      case 'recipient': return <Recipient />;
      case 'review': return <Review />;
      case 'biometric': return <Review />;
      case 'pin': return <PinScreen />;
      case 'payWith': return <PayWithScreen />;
      case 'confirm': return <Confirm />;
      case 'receipt': return <Receipt />;
      case 'checkout': return <Checkout />;
      case 'request': return <RequestScreen />;
      case 'verify': return <VerifyScreen />;
      case 'account': return <AccountScreen />;
      default: return <CardHome />;
    }
  })();

  const showBar = route === 'home';
  return (
    <div className="mx-auto min-h-full w-full max-w-[460px] px-4 sm:max-w-[560px] sm:px-6 lg:max-w-[720px] xl:max-w-[860px]">
      {demo && (
        <div className="flex justify-center pt-[calc(8px+env(safe-area-inset-top))]">
          <span className="rounded-full bg-brand px-3 py-1 text-[10px] font-bold tracking-widest text-white">
            DEMO · 100 LYD PRE-FUNDED
          </span>
        </div>
      )}
      <div key={route + tab} className="fade-in">{screen}</div>
      {showBar && <TabBar tab={tab} setTab={(t) => { setTab(t); go('home'); }} lang={lang} onPay={() => { setTab('pay'); go('home'); }} />}
    </div>
  );
}

function Inner() {
  const { authed, flow, confirmBiometric, cancelFlow, lang, toast } = useApp();
  if (!authed) return clerkConfigured() ? <ClerkGate /> : <Gate />;
  return (
    <>
      <Shell />
      <BiometricModal open={flow.step === 'biometric'} amountMinor={flow.amountMinor}
        recipientName={(flow.recipient as any)?.name || ''} onConfirm={confirmBiometric} onCancel={cancelFlow} lang={lang} />
      <Toast msg={toast} />
    </>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Inner />
    </AppProvider>
  );
}