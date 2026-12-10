import { QRCodeSVG } from 'qrcode.react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { UserProfile } from '@clerk/react';
import { useApp } from './store';
import { clerkConfigured } from './clerk';
import { getToken } from './lib';
import { normalizeQuery } from './identity';
import { buildReceiptPdf, downloadBlob } from './pdf';
import { api, fmt, fmtMinor, makeT, newIdem, toMinor, FACE_VERIFY_LYD, type Activity, type CardTier } from './lib';
import {
  Icon, Money, Button, Input, Card, ListRow, Avatar, Chip, EmptyState, Skeleton, ErrorState,
  Spinner, Sheet, TopBar, SlideToPay, BiometricModal, OfflineBanner, ContactTile, StatusPill,
  ActionTile, SegPill, PinPad, VerifiedAvatar,
} from './ui';

// ── 1. Home (Card tab) ───────────────────────────────────────────────────────

/**
 * Full-screen activity feed (the Activity tab). Home shows the latest few; this
 * is the whole history, grouped by day, with in/out totals up top so "where did
 * my money go?" is answerable without summing rows by hand.
 */
export function ActivityScreen() {
  const { lang, balance, activity, loading, error, refresh, go, userName, userImageUrl, openReceipt } = useApp();
  const t = makeT(lang);
  const ar = lang === 'ar';
  const [offline, setOffline] = useState(!navigator.onLine);
  useEffect(() => {
    const f = () => setOffline(!navigator.onLine);
    window.addEventListener('online', f); window.addEventListener('offline', f);
    return () => { window.removeEventListener('online', f); window.removeEventListener('offline', f); };
  }, []);
  const grouped = useMemo(() => {
    const startOfDay = (ms: number) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
    const today = startOfDay(Date.now());
    const dayMs = 86_400_000;
    const buckets = new Map<string, Activity[]>();
    for (const a of activity) {
      const age = Math.floor((today - startOfDay(a.createdAt)) / dayMs);
      const key = age <= 0 ? (ar ? 'اليوم' : 'Today')
        : age === 1 ? (ar ? 'أمس' : 'Yesterday')
        : new Date(a.createdAt).toLocaleDateString(ar ? 'ar-LY-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
      const list = buckets.get(key) ?? [];
      list.push(a);
      buckets.set(key, list);
    }
    return [...buckets.entries()];
  }, [activity, ar]);
  return (
    <div className="min-h-full bg-canvas px-4 pb-32 pt-[calc(6px+env(safe-area-inset-top))]">
      {offline && <OfflineBanner lang={lang} />}
      <div className="mb-3 flex items-center justify-between">
        <h1 className="text-[22px] font-extrabold tracking-tight text-ink">{t('activity')}</h1>
        <button onClick={() => go('account')} aria-label={ar ? 'الحساب' : 'Account'} className="-m-1 grid h-11 w-11 place-items-center rounded-full active:scale-95 transition">
          <VerifiedAvatar name={userName} imageUrl={userImageUrl} verified={!!balance?.kyc?.verified} size={36} />
        </button>
      </div>
      {activity.length > 0 && (
        <div className="mb-4 grid grid-cols-2 gap-3">
          <div className="rounded-2xl border border-line bg-white p-3.5">
            <div className="text-[12px] font-medium text-ink3">{ar ? 'الداخل' : 'Money in'}</div>
            <div className="money mt-1 text-[18px] font-extrabold text-success">
              +{fmtMinor(activity.filter((a) => a.direction === 'in').reduce((s, a) => s + a.amountMinor, 0))}
              <span className="ms-1 text-[0.62em] font-semibold text-ink3">LYD</span>
            </div>
          </div>
          <div className="rounded-2xl border border-line bg-white p-3.5">
            <div className="text-[12px] font-medium text-ink3">{ar ? 'الخارج' : 'Money out'}</div>
            <div className="money mt-1 text-[18px] font-extrabold text-ink">
              −{fmtMinor(activity.filter((a) => a.direction === 'out').reduce((s, a) => s + a.amountMinor, 0))}
              <span className="ms-1 text-[0.62em] font-semibold text-ink3">LYD</span>
            </div>
          </div>
        </div>
      )}
      {loading && activity.length === 0 ? (
        <Skeleton rows={4} />
      ) : error && activity.length === 0 ? (
        <ErrorState message={error} onRetry={refresh} />
      ) : activity.length === 0 ? (
        <EmptyState icon="activity" title={ar ? 'لا يوجد نشاط بعد' : 'No activity yet'}
          sub={ar ? 'ستظهر حركة أموالك هنا.' : 'Your money moves will show here.'}
          action={<Button variant="secondary" onClick={() => go('topup')}>{t('addCash')}</Button>} />
      ) : (
        <div className="flex flex-col gap-4">
          {grouped.map(([dayLabel, items]) => (
            <section key={dayLabel}>
              <div className="mb-2 px-1 text-[12px] font-bold text-ink2">{dayLabel}</div>
              <div className="flex flex-col gap-2">{items.map((a) => (
                <ActivityRow key={a.id} a={a} lang={lang}
                  onClick={() => openReceipt({ step: 'done', amountMinor: a.amountMinor, createdAt: a.createdAt, recipient: { name: a.counterparty?.name || a.reference, userId: a.counterparty?.userId, imageUrl: a.counterparty?.imageUrl ?? null }, note: '', source: 'keypad' })} />
              ))}</div>
            </section>
          ))}
        </div>
      )}
      {!!balance?.pendingMinor && (
        <div className="mt-4 text-center text-[12px] text-ink3">
          {t('pending')}: <span className="money">{fmtMinor(balance.pendingMinor)} LYD</span>
        </div>
      )}
    </div>
  );
}
/**
 * The Home "Send money" strip: real people the caller has actually moved money
 * with, derived from their own activity — never a seeded contact list. Tapping
 * one sets them as the recipient and goes to the amount keypad, which is the
 * whole point of putting recents on the home screen.
 */
function PeopleStrip({ limit = 8 }: { limit?: number }) {
  const { lang, activity, go, setScannedRecipient } = useApp();
  const ar = lang === 'ar';
  const people = useMemo(() => {
    const seen = new Map<string, { name: string; imageUrl?: string | null; last: number }>();
    for (const a of activity) {
      const c = a.counterparty;
      if (!c?.userId || seen.has(c.userId)) continue;
      seen.set(c.userId, { name: c.name || 'Miirra user', imageUrl: c.imageUrl ?? null, last: a.createdAt });
      if (seen.size >= limit) break;
    }
    return [...seen.entries()]
      .sort((x, y) => y[1].last - x[1].last)
      .map(([userId, v]) => ({ userId, name: v.name, imageUrl: v.imageUrl }));
  }, [activity, limit]);
  if (people.length === 0) {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-line bg-canvas p-4">
        <span className="grid h-10 w-10 place-items-center rounded-full bg-brandtint text-brand"><Icon name="user" className="h-5 w-5" /></span>
        <span className="flex-1">
          <span className="block text-[13px] font-bold text-ink">{ar ? 'ابحث عن أشخاص للدفع لهم' : 'Find people to pay'}</span>
          <span className="mt-0.5 block text-[12px] text-ink2">{ar ? 'ابحث مستخدمي ميرا أو امسح رمز QR.' : 'Search Miirra users or scan a QR.'}</span>
        </span>
        <button onClick={() => go('scanQr')} className="grid h-11 w-11 place-items-center rounded-full bg-brandtint text-brand" aria-label="scan"><Icon name="qr" className="h-5 w-5" /></button>
      </div>
    );
  }
  return (
    <div className="flex w-full gap-3 overflow-x-auto pb-1 no-scrollbar">
      {people.map((p) => (
        <ContactTile key={p.userId} name={p.name}
          onClick={() => { setScannedRecipient({ userId: p.userId, name: p.name }); go('keypad'); }} />
      ))}
    </div>
  );
}
/** Build a shareable receipt payload — the device share sheet when available. */
function shareReceipt(f: { amountMinor: number; recipient: any; txId?: string } | null, showToast: (m: string) => void, t: (k: string) => string) {
  const amount = fmtMinor(f?.amountMinor ?? 0);
  const to = (f?.recipient as any)?.name || '—';
  const text = `Miirra Pay · ${amount} LYD to ${to}${f?.txId ? ' · ' + f.txId : ''}`;
  const nav = navigator as any;
  if (nav.share) { nav.share({ title: t('receipt'), text }).catch(() => showToast(t('copied'))); return; }
  nav.clipboard?.writeText(text);
  showToast(t('copied'));
}
export function CardHome() {
  const { lang, balance, activity, loading, error, refresh, go, setTab, openQr, userName, userImageUrl, demo, openReceipt } = useApp();
  const t = makeT(lang);
  const ar = lang === 'ar';
  const [offline, setOffline] = useState(!navigator.onLine);
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    const f = () => setOffline(!navigator.onLine);
    window.addEventListener('online', f); window.addEventListener('offline', f);
    return () => { window.removeEventListener('online', f); window.removeEventListener('offline', f); };
  }, []);
  const avail = balance?.availableMinor ?? 0;
  const rows = showAll ? activity : activity.slice(0, 6);
  /** Day buckets for the activity feed: "Today" / "Yesterday" / a date. */
  const grouped = useMemo(() => {
    const startOfDay = (ms: number) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
    const today = startOfDay(Date.now());
    const dayMs = 86_400_000;
    const buckets = new Map<string, Activity[]>();
    for (const a of rows) {
      const age = Math.floor((today - startOfDay(a.createdAt)) / dayMs);
      const key = age <= 0 ? (ar ? 'اليوم' : 'Today')
        : age === 1 ? (ar ? 'أمس' : 'Yesterday')
        : new Date(a.createdAt).toLocaleDateString(ar ? 'ar-LY-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
      const list = buckets.get(key) ?? [];
      list.push(a);
      buckets.set(key, list);
    }
    return [...buckets.entries()];
  }, [rows, ar]);
  // "This week" delta: the net of the caller's own settled movements in the last
  // 7 days, from the same feed the activity list renders — so the headline and
  // the list can never disagree.
  const week = useMemo(() => {
    const since = Date.now() - 7 * 86_400_000;
    let net = 0;
    for (const a of activity) {
      if (a.createdAt < since || a.pending) continue;
      net += (a.direction === 'in' ? 1 : -1) * (a.amountMinor - (a.feeMinor || 0));
    }
    return { net, count: activity.filter((a) => a.createdAt >= since).length };
  }, [activity]);
  return (
    <div className="min-h-full bg-canvas">
      {offline && <OfflineBanner lang={lang} />}
      {/* ── Home header: the person, a greeting, and the QR action ─────────── */}
      {/* Who you are and the fastest way to get paid sit on the light canvas;
          the dark card below is reserved for the number itself. */}
      <div className="mx-4 mt-[calc(6px+env(safe-area-inset-top))] flex items-center gap-3">
        <button onClick={() => go('account')} aria-label={ar ? 'الحساب' : 'Account'}
          className="-m-1 flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 rounded-full p-1 active:scale-95 transition">
          <VerifiedAvatar name={userName} imageUrl={userImageUrl} verified={!!balance?.kyc?.verified} size={40} />
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-extrabold leading-tight text-ink">{userName}</span>
            <span className="mt-0.5 block truncate text-[12px] font-medium text-ink2">{greeting(ar)}</span>
          </span>
          {!!balance?.kyc?.verified && (
            <span className="rounded-full bg-success/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-success">
              {ar ? 'موثّق' : 'Verified'}
            </span>
          )}
        </button>
        <button onClick={() => openQr('my')} aria-label={ar ? 'رمز QR' : 'QR code'}
          className="grid h-11 w-11 flex-shrink-0 place-items-center rounded-full border border-line bg-white text-ink shadow-[0_3px_10px_rgba(0,0,0,.05)] active:scale-95 transition">
          <Icon name="qr" className="h-5 w-5" />
        </button>
      </div>
      {/* ── Immersive balance card (dark, floating) ────────────────────────── */}
      {/* Just the number and its weekly direction: the "Available" caption and
          the "Secure ledger" badge both competed with the amount for nothing. */}
      <div className="bal-card mx-4 mt-3 px-5 pb-6 pt-7">
        <div className="text-center">
          {loading && !balance
            ? <div className="skeleton-dark mx-auto h-[46px] w-2/5" />
            : <Money minor={avail} className="block px-2 text-[34px] font-extrabold leading-none tracking-tight text-white sm:px-4 sm:text-[42px]" />}
          {/* Weekly change — words AND an icon, never colour alone. */}
          <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[12px] font-bold text-white">
            <Icon name={week.net > 0 ? 'up' : week.net < 0 ? 'down' : 'activity'} className="h-3.5 w-3.5" />
            {week.net === 0
              ? (ar ? `لا تغيير هذا الأسبوع · ${week.count} حركة` : `No change this week · ${week.count} moves`)
              : (ar
                  ? `${week.net > 0 ? '↑' : '↓'} ${fmtMinor(Math.abs(week.net))} هذا الأسبوع`
                  : `${week.net > 0 ? '+' : '−'}${fmtMinor(Math.abs(week.net))} this week`)}
          </div>
          {!!balance?.pendingMinor && (
            <div className="mt-2 text-[12.5px] text-white/70">{t('pending')}:{' '}
              <span className="money">{fmtMinor(balance.pendingMinor)} LYD</span>
            </div>
          )}
        </div>
      </div>
      {/* ── Balance actions: Top up + Withdraw ────────────────────────────── */}
      {/* The two actions a user takes against their balance. Request / Send /
          Scan live on the Pay tab next to the amount keypad, so this grid is
          exactly the two that move money in and out of the wallet. */}
      {/* 12pt below the hero, 12pt between the two columns. */}
      <div className="mx-4 mt-3 grid grid-cols-2 gap-3">
        <ActionTile icon="plus" label={t('addCash')} onClick={() => go('topup')} tone="in" wide />
        <ActionTile icon="up" label={t('cashOut')} onClick={() => go('withdraw')} tone="out" wide />
      </div>
      {/* ── Identity status: an achievement when verified, a nudge when not ─── */}
      {balance?.kyc?.verified ? (
        <div className="mx-4 mt-3 flex items-center gap-3 rounded-2xl border border-success/25 bg-successsoft px-4 py-3.5">
          <span className="grid h-11 w-11 flex-shrink-0 place-items-center rounded-full bg-success text-white">
            <Icon name="check" className="h-5 w-5" />
          </span>
          <span className="flex-1">
            <span className="block text-[14px] font-bold text-success">{ar ? 'هويّتك موثّقة' : 'Identity verified'}</span>
            <span className="mt-0.5 block text-[12px] text-ink2">
              {ar ? 'يمكنك إرسال أكثر من 299 د.ل يومياً.' : 'You can send more than 299 LYD a day.'}
            </span>
          </span>
          <button onClick={() => go('verify')} className="inline-flex min-h-[44px] items-center rounded-full bg-white px-3.5 text-[12px] font-bold text-ink2 active:bg-canvas">
            {ar ? 'التفاصيل' : 'Details'}
          </button>
        </div>
      ) : (
        <div onClick={() => go('verify')} role="button"
          className="mx-4 mt-3 flex cursor-pointer items-center gap-3 rounded-2xl border border-line bg-white p-3.5 shadow-[0_3px_10px_rgba(0,0,0,.04)] active:scale-[.99] transition">
          <span className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-full bg-brandtint text-brand"><Icon name="face" className="h-5 w-5" /></span>
          <span className="flex-1">
            <span className="block text-[14px] font-bold text-ink">{ar ? 'أكّد أنّها أنت' : 'Confirm it’s you'}</span>
            <span className="mt-0.5 block text-[12px] text-ink2">{ar ? 'افتح حدوداً أعلى — نحو دقيقتين فقط' : 'Unlock higher limits — about 2 minutes'}</span>
          </span>
          <span className="rounded-full bg-brand px-3 py-1.5 text-[12px] font-bold text-white">{ar ? 'ابدأ' : 'Start'}</span>
        </div>
      )}
      {/* ── Light sheet: people then money ─────────────────────────────────── */}
      <section className="mt-4 rounded-t-[24px] bg-white px-4 pb-[120px] pt-5">
        <div className="mb-3.5 flex items-center justify-between">
          <h2 className="text-[16px] font-extrabold text-ink">{ar ? 'إرسال الأموال' : 'Send money'}</h2>
          <button onClick={() => go('recipient')} className="inline-flex h-11 items-center rounded-full px-2.5 text-[12.5px] font-bold text-brand active:bg-brandtint">{ar ? 'عرض الكل' : 'View all'}</button>
        </div>
        <PeopleStrip limit={8} />
        <div className="mb-3 mt-6 flex items-center justify-between">
          <h2 className="text-[16px] font-extrabold text-ink">{t('activity')}</h2>
          <button onClick={refresh} className="inline-flex h-11 items-center rounded-full px-2.5 text-[12.5px] font-bold text-brand active:bg-brandtint">{t('refresh')}</button>
        </div>
        {loading && activity.length === 0 ? (
          <Skeleton rows={3} />
        ) : error && activity.length === 0 ? (
          <ErrorState message={error} onRetry={refresh} />
        ) : activity.length === 0 ? (
          <EmptyState icon="activity" title={ar ? 'لا يوجد نشاط بعد' : 'No activity yet'}
            sub={ar ? 'ستظهر حركة أموالك هنا.' : 'Your money moves will show here.'}
            action={<Button variant="secondary" onClick={() => go('topup')}>{t('addCash')}</Button>} />
        ) : (
          <>
            {/* Grouped by day: a flat 20-row list makes it hard to answer
                "when did that happen?" without reading every timestamp. */}
            {grouped.map(([dayLabel, items]) => (
              <section key={dayLabel} className="mb-4">
                <div className="mb-3 px-1 text-[12px] font-bold text-ink2">{dayLabel}</div>
                <div className="flex flex-col gap-3">{items.map((a) => (
                  <ActivityRow key={a.id} a={a} lang={lang}
                    onClick={() => openReceipt({ step: 'done', amountMinor: a.amountMinor, createdAt: a.createdAt, recipient: { name: a.counterparty?.name || a.reference, userId: a.counterparty?.userId, imageUrl: a.counterparty?.imageUrl ?? null }, note: '', source: 'keypad' })} />
                ))}</div>
              </section>
            ))}
            {activity.length > 6 && (
              <button onClick={() => setShowAll((s) => !s)} className="mt-1 flex h-11 w-full items-center justify-center rounded-full border border-line bg-white text-[13px] font-bold text-ink2">
                {showAll ? (ar ? 'عرض أقل' : 'View less') : (ar ? 'عرض الكل' : 'View all')}
              </button>
            )}
          </>
        )}
      </section>
    </div>
  );
}
export function TopUp() {
  const { lang, go, showToast, setLinkedIban } = useApp();
  const t = makeT(lang);
  const ar = lang === 'ar';
  const [mode, setMode] = useState<'bank' | 'user'>('bank');
  const [amount, setAmount] = useState('');
  const [iban, setIban] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ref: string; minor: number } | null>(null);
  const [err, setErr] = useState('');
  const quick = [20, 50, 100, 250];
  const doTopup = async () => {
    setErr('');
    let minor; try { minor = toMinor(parseFloat(amount || '0')); } catch { return setErr(ar ? 'مبلغ غير صالح' : 'Enter a valid amount'); }
    if (minor <= 0) return setErr(ar ? 'مبلغ غير صالح' : 'Enter a valid amount');
    setBusy(true);
    try {
      const r = await api.topup({ idempotencyKey: newIdem('topup'), amountMinor: minor, rail: mode === 'bank' ? 'bank_transfer' : 'peer_mesh_receive' });
      if (mode === 'bank' && iban) setLinkedIban(iban);
      setResult({ ref: r.depositReference || r.id, minor });
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  if (result) return (
    <Screen title={ar ? 'شحن الرصيد' : 'Top up'} back={() => go('home')}>
      <Card className="text-center">
        <span className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full bg-successsoft text-success"><Icon name="check" className="h-7 w-7" /></span>
        <div className="text-[14px] font-semibold text-ink2">{ar ? 'تم إنشاء طلب الشحن' : 'Top-up created'}</div>
        <Money minor={result.minor} className="mt-1 block text-[34px] font-extrabold tracking-tight text-ink" />
      </Card>
      <Card className="mt-3">
        <div className="text-[12px] font-semibold text-ink2">{ar ? 'اكتب هذا المرجع عند التحويل' : 'Quote this reference on your transfer'}</div>
        <div className="mt-1 flex items-center gap-2">
          <span className="flex-1 truncate font-mono text-[15px] font-bold text-ink" dir="ltr">{result.ref}</span>
          <button onClick={() => { navigator.clipboard?.writeText(result.ref); showToast(t('copied')); }}
            className="grid h-11 w-11 place-items-center rounded-full bg-brandsoft text-brand"><Icon name="copy" className="h-4 w-4" /></button>
        </div>
        <div className="mt-3 text-[12px] text-ink3" dir="ltr">IBAN · LY00 0000 0000 0000 0000 0000</div>
      </Card>
      <p className="mt-3 text-[12px] text-ink2">{ar ? 'يُضاف الرصيد تلقائياً عند مطابقة التحويل البنكي الوارد.' : 'Your balance is credited automatically when the bank transfer is matched.'}</p>
      <div className="mt-5 flex gap-3">
        <Button variant="secondary" onClick={() => { setResult(null); setAmount(''); }}>{ar ? 'شحن آخر' : 'New top-up'}</Button>
        <Button onClick={() => go('home')}>{t('done')}</Button>
      </div>
    </Screen>
  );
  return (
    <Screen title={ar ? 'شحن الرصيد' : 'Top up'} back={() => go('home')}>
      <div className="mb-4 grid grid-cols-2 gap-2 rounded-full border border-line bg-white p-1">
        <button onClick={() => setMode('bank')} className={`min-h-[40px] rounded-full text-[13px] font-semibold ${mode === 'bank' ? 'bg-brand text-white' : 'text-ink2'}`}>{t('bankTransfer')}</button>
        <button onClick={() => setMode('user')} className={`min-h-[40px] rounded-full text-[13px] font-semibold ${mode === 'user' ? 'bg-brand text-white' : 'text-ink2'}`}>{t('fromUser')}</button>
      </div>
      {mode === 'bank' ? (
        <>
          <Card className="mb-4">
            <div className="text-[12px] font-semibold text-ink2">{ar ? 'التحويل البنكي · LYPay / IBAN' : 'Bank transfer · LYPay / IBAN'}</div>
            <div className="mt-1 flex items-center justify-between gap-2">
              <span className="truncate font-mono text-[15px] font-bold text-ink" dir="ltr">LY00 0000 0000 0000 0000 0000</span>
              <button onClick={() => { navigator.clipboard?.writeText('LY00000000000000000000'); showToast(t('copied')); }}
                className="grid h-11 w-11 flex-shrink-0 place-items-center rounded-full bg-brandsoft text-brand"><Icon name="copy" className="h-4 w-4" /></button>
            </div>
            <div className="mt-3 flex gap-2">
              <button onClick={() => go('scanQr')} className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-full border border-line bg-white text-[13px] font-semibold text-ink2"><Icon name="qr" className="h-4 w-4" /> {t('depositQr')}</button>
              <button onClick={() => go('scanIban')} className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-full border border-line bg-white text-[13px] font-semibold text-ink2"><Icon name="camera" className="h-4 w-4" /> {t('scanIban')}</button>
            </div>
          </Card>
          <Input label={ar ? 'آيبان البنك الذي تموّل منه (يُسجَّل للسحب)' : 'Your funding bank IBAN (saved for withdrawals)'}
            value={iban} onChange={setIban} placeholder="LY…" dir="ltr" />
        </>
      ) : (
        <Card className="text-center">
          <div className="mx-auto mb-3 h-40 w-40 rounded-2xl bg-white p-3 border border-line"><QRCodeSVG value={`miirra-pay:/@receive`} size={148} /></div>
          <div className="text-[13px] text-ink2">{ar ? 'شارك رمزك أو معرّفك لتستلم' : 'Share your QR or @handle to get paid'}</div>
        </Card>
      )}
      <div className="mb-3 flex gap-2">
        {quick.map((q) => <button key={q} onClick={() => setAmount(String(q))} className="flex min-h-[40px] flex-1 items-center justify-center rounded-full border border-line bg-white text-[14px] font-semibold text-ink2">{q}</button>)}
      </div>
      <div className="mb-3 flex items-center gap-2 rounded-xl border border-line bg-white px-4 focus-within:border-brand">
        <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} inputMode="decimal" placeholder="0.00"
          className="min-h-[56px] w-full bg-transparent text-[28px] font-extrabold text-ink outline-none placeholder:text-ink3" />
        <span className="text-[15px] font-bold text-ink2">LYD</span>
      </div>
      {err && <div className="mb-3 rounded-xl bg-dangersoft px-3 py-2 text-[13px] font-medium text-danger">{err}</div>}
      <Button onClick={doTopup} disabled={busy}>{busy && <Spinner className="h-4 w-4" />} {t('topUp')}</Button>
    </Screen>
  );
}
// ── 3. Camera IBAN scanner ─────────────────────────────────────────────────────
export function ScanIban() {
  const { lang, go, showToast } = useApp();
  const t = makeT(lang);
  const ar = lang === 'ar';
  const [note, setNote] = useState('');
  const [detected, setDetected] = useState('');
  const [ocrBusy, setOcrBusy] = useState(false);
  const [torch, setTorch] = useState(false);
  const cam = useCamera();
  const runOcr = async () => {
    setOcrBusy(true); setNote('');
    try {
      const iban = parseIban(await ocrText(cam.ref.current));
      if (iban) { setDetected(iban); showToast(ar ? 'تم المسح' : 'IBAN detected'); }
      else setNote(ar ? 'لم يُعثر على آيبان — أدخله يدوياً' : 'No IBAN found — enter manually');
    } catch { setNote(ar ? 'المسح غير متاح' : 'OCR unavailable'); }
    finally { setOcrBusy(false); }
  };
  return (
    <Screen title={ar ? 'مسح الآيبان بالكاميرا' : 'Scan IBAN with camera'} back={() => go('topup')}>
      <div className="relative mx-auto aspect-[3/4] w-full max-w-[320px] overflow-hidden rounded-3xl border border-line bg-ink">
        {cam.state === 'on'
          ? <video ref={cam.ref} className="absolute inset-0 h-full w-full object-cover" autoPlay playsInline muted />
          : <div className="absolute inset-0 opacity-40" style={{ background: 'radial-gradient(circle at 50% 40%, #1e293b, #020617)' }} />}
        <div className="absolute inset-x-8 top-1/2 h-24 -translate-y-1/2 rounded-xl border-2 border-brand">
          <div className="scanline absolute inset-x-0 top-0 h-10 bg-gradient-to-b from-brand/50 to-transparent" />
        </div>
        <button onClick={() => setTorch((v) => !v)} className="absolute end-3 top-3 grid h-10 w-10 place-items-center rounded-full bg-white/15 text-white backdrop-blur"><Icon name="torch" className="h-5 w-5" /></button>
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-4">
          <div className="text-[12px] text-white/70">{ar ? 'وجّه الكاميرا إلى الآيبان' : 'Point the camera at an IBAN'}</div>
          <div className="mt-1 truncate font-mono text-[15px] font-bold text-white" dir="ltr">{detected || '—'}</div>
        </div>
        {cam.state === 'denied' && <div className="absolute inset-x-0 top-2 text-center text-[11px] text-white/70">{t('cameraDenied')}</div>}
      </div>
      <div className="mt-4 flex gap-2">
        <Button onClick={runOcr} disabled={ocrBusy || cam.state !== 'on'}>
          {ocrBusy ? <Spinner className="h-4 w-4" /> : <Icon name="scan" className="h-4 w-4" />} {ar ? 'مسح ضوئي' : 'Capture & OCR'}
        </Button>
        <Button variant="secondary" onClick={() => { if (detected) { showToast(t('copied')); go('topup'); } }} disabled={!detected}>{ar ? 'تعبئة' : 'Auto-fill'}</Button>
      </div>
      {note && <div className="mt-2 text-center text-[13px] text-danger">{note}</div>}
      <div className="mt-4"><Input label={ar ? 'أو الصق الآيبان يدوياً' : 'Or paste an IBAN manually'} value={detected} onChange={setDetected} dir="ltr" placeholder="LY…" /></div>
    </Screen>
  );
}
// ── 4. Withdraw (same account + typed IBAN match) ─────────────────────────────
export function Withdraw() {
  const { lang, go, linkedIban } = useApp();
  const t = makeT(lang);
  const ar = lang === 'ar';
  const [amount, setAmount] = useState('');
  const [typed, setTyped] = useState('');
  const [err, setErr] = useState('');
  const norm = (s: string) => s.replace(/\s+/g, '').toUpperCase();
  const matches = !!linkedIban && norm(typed) === norm(linkedIban);
  const amountMinor = (() => { try { return toMinor(parseFloat(amount || '0')); } catch { return 0; } })();
  if (!linkedIban) {
    return (
      <Screen title={t('withdraw')} back={() => go('home')}>
        <EmptyState icon="lock" title={ar ? 'لا يوجد حساب بنكي مرتبط' : 'No linked bank account'}
          sub={ar ? 'أضف رصيداً عبر تحويل بنكي أولاً لربط حسابك.' : 'Top up via a bank transfer first to link your account.'}
          action={<Button onClick={() => go('topup')}>{t('topUp')}</Button>} />
      </Screen>
    );
  }
  return (
    <Screen title={t('withdraw')} back={() => go('home')}>
      <Card className="mb-4">
        <div className="text-[12px] font-semibold text-ink2">{t('sameAccount')}</div>
        <div className="mt-1 flex items-center gap-2">
          <span className="flex-1 truncate font-mono text-[15px] font-bold text-ink" dir="ltr">{linkedIban}</span>
          <Icon name="lock" className="h-4 w-4 text-ink3" />
        </div>
      </Card>
      <div className="mb-3 flex items-center gap-2 rounded-xl border border-line bg-white px-4 focus-within:border-brand">
        <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} inputMode="decimal" placeholder="0.00"
          className="min-h-[56px] w-full bg-transparent text-[28px] font-extrabold text-ink outline-none placeholder:text-ink3" />
        <span className="text-[15px] font-bold text-ink2">LYD</span>
      </div>
      <Input label={t('typeIban')} value={typed} onChange={setTyped} dir="ltr" placeholder="LY…"
        error={typed && !matches ? t('ibanMismatch') : null} />
      {typed && !matches && <div className="mb-2 text-[12px] font-medium text-danger">{t('ibanMismatch')}</div>}
      {matches && <div className="mb-2 flex items-center gap-1 text-[12px] font-semibold text-success"><Icon name="check" className="h-3.5 w-3.5" /> {ar ? 'مطابق' : 'Matches'}</div>}
      <Button onClick={() => { if (amountMinor <= 0) { setErr(ar ? 'مبلغ غير صالح' : 'Enter an amount'); return; } setErr(''); go('confirm'); }} disabled={!matches || amountMinor <= 0}>{t('submit')}</Button>
      {!!err && <div className="mt-2 text-[13px] text-danger">{err}</div>}
    </Screen>
  );
}
// ── 5. Keypad home (Pay tab) ──────────────────────────────────────────────────
export function KeypadHome() {
  const { lang, balance, go, showToast, draftAmountMinor, setDraftAmountMinor, initiatePayment, scannedRecipient, setScannedRecipient } = useApp();
  const t = makeT(lang);
  const ar = lang === 'ar';
  const [entry, setEntry] = useState(() => (draftAmountMinor > 0 ? String(draftAmountMinor / 100) : ''));
  // The amount lives in the store while the user is away (set before going to
  // the recipient screen, and by a QR code that carries ?amt=). Adopt it on
  // return, so an amount typed before scanning is not lost.
  useEffect(() => {
    if (draftAmountMinor > 0) setEntry(String(draftAmountMinor / 100));
  }, [draftAmountMinor]);
  const amount = parseFloat(entry || '0');
  const pay = () => {
    if (amount <= 0) return showToast(t('amount'));
    if (scannedRecipient) {
      // QR send: recipient came from the scanned code — send straight to review.
      initiatePayment({ amountMinor: toMinor(amount), recipient: scannedRecipient, note: '', source: 'keypad' });
      setScannedRecipient(null);
    } else {
      setDraftAmountMinor(toMinor(amount));
      go('recipient');
    }
  };
  // Light reading surface, like Card and Activity: the three dock tabs have to
  // read as one app, and a dark pad here showed a light gutter either side of
  // it (the shell's own side padding). The amount is still the only large
  // element on the screen, so the one decision this screen asks (how much)
  // still has nothing competing with it.
  return (
    <div className="-mx-4 flex min-h-dvh flex-col bg-canvas px-4 pb-[calc(7.5rem+env(safe-area-inset-bottom))] text-ink sm:-mx-6">
      {scannedRecipient && (
        <div className="card mx-auto mt-2 w-full max-w-[340px] p-4">
          <div className="flex items-center gap-3">
            <Avatar name={scannedRecipient.name} size={46} />
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-bold uppercase tracking-wide text-brand">
                {ar ? 'الدفع إلى' : 'Pay to'}
              </div>
              <div className="truncate text-[15.5px] font-extrabold text-ink">{scannedRecipient.name}</div>
              <div className="truncate text-[11.5px] text-ink3" dir="ltr">
                {scannedRecipient.userId}
              </div>
            </div>
            <button onClick={() => setScannedRecipient(null)} aria-label={ar ? 'إلغاء' : 'Clear'}
              className="grid h-11 w-11 flex-shrink-0 place-items-center rounded-full bg-canvas text-ink2 active:scale-95 transition">
              <Icon name="close" className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-3 flex items-center gap-1.5 border-t border-line pt-3 text-[11.5px] font-semibold text-ink3">
            <Icon name="check" className="h-3.5 w-3.5 text-success" />
            {ar ? 'تمت قراءة الرمز — أدخل المبلغ' : 'QR read — enter the amount'}
          </div>
        </div>
      )}
      {/* Amount hero. The Available pill and the readout share ONE block that
          owns about a third of the viewport (min(280px, 32dvh)), vertically
          centred with a gap-4 between them, so the amount is unambiguously the
          largest thing on the screen. dvh + min() (not a %) so the basis is a
          definite length inside this min-height-driven column. */}
      <div className="flex shrink-0 grow-0 basis-[min(320px,32dvh)] flex-col items-center justify-center gap-4 px-2 py-4">
        <div className="mx-auto rounded-full border border-line bg-white px-4 py-2 text-[13px] font-bold text-ink2 shadow-[0_1px_2px_rgba(13,15,22,.05)]">
          <span className="money">{fmtMinor(balance?.availableMinor ?? 0)}</span> <span className="opacity-60">LYD</span> · {t('available')}
        </div>
        <div className="money text-6xl font-extrabold leading-none tracking-tight text-ink">
          {entry ? fmt(amount) : '0.00'}
          <span className="ms-2 align-top text-xl font-semibold text-ink3">LYD</span>
        </div>
      </div>
      {/* The keypad takes the space that is left, so its bottom edge meets the
          action row with no dead band. min-h-0 lets it give space back to the
          hero above on short screens instead of pushing the action row off. */}
      <div className="mx-auto grid w-full max-w-[330px] min-h-0 flex-1 grid-cols-3 grid-rows-4 gap-x-4 gap-y-2.5">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del'].map((k) => (
          <button key={k} aria-label={k === 'del' ? 'Delete' : k}
            onClick={() => {
              if (k === 'del') return setEntry((e) => e.slice(0, -1));
              if (k === '.') return setEntry((e) => (e.includes('.') ? e : (e || '0') + '.'));
              setEntry((e) => (e.length < 9 ? e + k : e));
            }} className="b-key b-key-light h-full w-full">
            {k === 'del'
              ? <><Icon name="del" className="w-7 h-7" /><span className="sr-only">Backspace</span></>
              : k}
          </button>
        ))}
      </div>
      <div className="mx-auto mt-3 grid w-full max-w-[330px] grid-cols-3 gap-2.5">
        <button onClick={() => go('request')} className="flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-2xl border border-line bg-white text-[12px] font-bold text-ink2 active:scale-95 transition">
          <Icon name="down" className="h-5 w-5" />{ar ? 'اطلب' : 'Request'}
        </button>
        <button onClick={() => go('scanQr')} className="flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-2xl border border-line bg-white text-[12px] font-bold text-ink2 active:scale-95 transition">
          <Icon name="qr" className="h-5 w-5" />{ar ? 'مسح سريع' : 'Quick scan'}
        </button>
        <button onClick={pay} className="flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-2xl grad-blue text-[12px] font-extrabold text-white active:scale-95 transition">
          <Icon name="send" className="h-5 w-5" />{ar ? 'إرسال' : 'Send'}
        </button>
      </div>
    </div>
  );
}
// ── 7. Recipient & note ────────────────────────────────────────────────────────
type DirUser = { userId: string; name: string; username?: string | null; phone?: string | null; email?: string | null; imageUrl?: string | null };
export function Recipient() {
  const { lang, go, initiatePayment, draftAmountMinor, activity } = useApp();
  const t = makeT(lang);
  const ar = lang === 'ar';
  const [q, setQ] = useState('');
  const [note, setNote] = useState('');
  const [results, setResults] = useState<DirUser[]>([]);
  const [all, setAll] = useState<DirUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const debounce = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(debounce.current), []);
  const onQuery = (v: string) => {
    setQ(v);
    window.clearTimeout(debounce.current);
    const nq = normalizeQuery(v);
    if (nq.length < 2) { setResults([]); setSearched(false); return; }
    debounce.current = window.setTimeout(async () => {
      setSearching(true);
      try {
        const j = await api.users(normalizeQuery(v));
        setResults(j.users || []);
        setSearched(true);
      } catch { setResults([]); }
      finally { setSearching(false); }
    }, 350);
  };
  // "All contacts" browses the real Miirra directory (never a fake seeded list).
  const browseAll = async () => {
    setBrowsing(true);
    try { const j = await api.users(''); setAll(j.users || []); } catch { setAll([]); }
    finally { setBrowsing(false); }
  };
  // "Recent" is derived from the caller's own money movement — real people they
  // have actually paid or been paid by, newest first. Nothing is invented. The
  // sub-line says HOW they last moved money with that person, which is the
  // useful part of a recents row; the raw id would just be noise.
  const recent = useMemo(() => {
    const seen = new Map<string, { u: DirUser; at: number; direction: Activity['direction'] }>();
    for (const a of activity) {
      const c = a.counterparty;
      if (!c?.userId || seen.has(c.userId)) continue;
      seen.set(c.userId, {
        u: { userId: c.userId, name: c.name || 'Miirra user', imageUrl: c.imageUrl ?? null },
        at: a.createdAt,
        direction: a.direction,
      });
      if (seen.size >= 8) break;
    }
    return [...seen.values()];
  }, [activity]);
  const payUser = (u: DirUser) => {
    initiatePayment({ amountMinor: draftAmountMinor, recipient: { userId: u.userId, name: u.name }, note, source: 'keypad' });
    // Step to the source selector (Pay with) before Review — the concept's flow.
    go('payWith');
  };
  const userRow = (u: DirUser) => (
    <ListRow key={u.userId} onClick={() => payUser(u)}
      leading={<Avatar name={u.name} size={44} imageUrl={u.imageUrl ?? undefined} />}
      title={u.name}
      meta={<span dir="ltr">{u.username ? '@' + u.username : (u.phone || u.userId || '')}</span>}
      trailing={<span className="grid h-8 w-8 place-items-center rounded-full bg-brandsoft text-brand"><Icon name="send" className="h-4 w-4" /></span>} />
  );
  return (
    <Screen title={t('recipient')} back={() => go('keypad')}>
      <Card className="mb-4">
        <div className="mb-2.5 text-[12px] font-semibold text-ink2">
          {ar ? 'ابحث برقم الهاتف أو الاسم أو المعرّف، أو امسح رمز المستلم' : 'Search phone, name or id — or scan the recipient’s Miirra QR'}
        </div>
        <div className="flex items-center gap-2 rounded-full border border-line px-3.5">
          <Icon name="scan" className="h-4 w-4 flex-shrink-0 text-ink3" />
          <input autoFocus value={q} onChange={(e) => onQuery(e.target.value)} placeholder={t('search')} dir="ltr"
            className="min-h-[44px] w-full bg-transparent text-[15px] text-ink outline-none placeholder:text-ink3" />
          {searching && <Spinner className="h-4 w-4" />}
          <button onClick={() => go('scanQr')} className="grid h-11 w-11 flex-shrink-0 place-items-center rounded-full bg-brandsoft text-brand" aria-label="scan"><Icon name="qr" className="h-5 w-5" /></button>
        </div>
      </Card>
      {/* ── Search results ─────────────────────────────────────────────────── */}
      {results.length > 0 && (
        <>
          <SectionLabel>{ar ? `نتائج البحث (${results.length})` : `${results.length} ${results.length === 1 ? 'person' : 'people'} found`}</SectionLabel>
          <div className="space-y-2">{results.map(userRow)}</div>
        </>
      )}
      {searched && results.length === 0 && !searching && (
        <EmptyState icon="user" title={ar ? 'لا توجد نتائج' : 'No one found'}
          sub={ar ? 'تأكد من الرقم، أو اطلب من المستخدم رمز QR الخاص به.' : 'Check the number, or ask them for their QR.'} />
      )}
      {/* ── No query: real recent strip, then the browseable directory ─────── */}
      {!searched && (
        <>
          {recent.length > 0 && (
            <section className="mb-5">
              <SectionLabel>{ar ? 'الأخيرون' : 'Recent'}</SectionLabel>
              {/* A horizontal strip, not a vertical list: recents are about
                  recognising a face fast, and eight stacked rows buried that
                  under the directory below. */}
              <div className="flex w-full gap-3 overflow-x-auto pb-1 no-scrollbar">
                {recent.map(({ u, at, direction }, i) => (
                  <ContactTile key={`r-${u.userId}`} name={u.name} onClick={() => payUser(u)}
                    sub={(direction === 'in'
                      ? (ar ? 'استلمت منه · ' : 'Received from ') + timeAgo(at, ar)
                      : (ar ? 'أرسلت له · ' : 'Sent to ') + timeAgo(at, ar))} />
                ))}
              </div>
            </section>
          )}
          <div className="mb-2.5 flex items-center justify-between px-1">
            <span className="text-[12px] font-semibold text-ink2">{ar ? 'جميع مستخدمي ميرا' : 'All Miirra users'}</span>
            {!all.length && (
              <button onClick={browseAll} className="text-[12px] font-bold text-brand">
                {browsing ? <Spinner className="h-3 w-3" /> : (ar ? 'تصفّح' : 'Browse all')}
              </button>
            )}
          </div>
          {browsing && !all.length && <Skeleton rows={3} />}
          {!browsing && all.length === 0 && (
            <Card className="mb-4">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-full bg-brandsoft text-brand"><Icon name="user" className="h-5 w-5" /></span>
                <span className="flex-1">
                  <span className="block text-[13px] font-bold text-ink">{ar ? 'ابحث أو تصفّح المستخدمين' : 'Search or browse Miirra users'}</span>
                  <span className="mt-0.5 block text-[12px] text-ink2">{ar ? 'اضغط "تصفّح الكل" لعرض القائمة.' : 'Tap "Browse all" to see everyone on Miirra.'}</span>
                </span>
              </div>
              <div className="mt-3"><Button variant="secondary" onClick={browseAll} disabled={browsing}>{ar ? 'تصفّح كل المستخدمين' : 'Browse all Miirra users'}</Button></div>
            </Card>
          )}
          {all.length > 0 && <div className="space-y-2">{all.map(userRow)}</div>}
        </>
      )}
      <div className="mt-5"><Input label={t('note')} value={note} onChange={setNote} /></div>
    </Screen>
  );
}
function SectionLabel({ children }: { children: React.ReactNode }) {
  return <div className="mb-2 px-1 text-[12px] font-semibold text-ink2">{children}</div>;
}
// ── 8. Review + Slide to Pay ───────────────────────────────────────────────────
export function Review() {
  const { lang, flow, completeSwipe, go, userName, userImageUrl } = useApp();
  const t = makeT(lang);
  const ar = lang === 'ar';
  const r = flow.recipient as any;
  const name = r?.name || r?.raw || '—';
  const rPhoto: string | null = r?.imageUrl ?? null;
  const fee = 0;
  const big = flow.amountMinor > FACE_VERIFY_LYD * 100;
  // The confirm step, on the immersive blue gradient: this is the last moment
  // before money moves, so it gets the heaviest surface in the app.
  return (
    <div className="grad-review -mx-4 flex min-h-dvh flex-col px-5 pb-[calc(2.5rem+env(safe-area-inset-bottom))] pt-[calc(8px+env(safe-area-inset-top))] text-white sm:-mx-6">
      <div className="mb-3">
        <button onClick={() => go('keypad')} aria-label="Back"
          className="grid h-11 w-11 place-items-center rounded-full text-white/90 active:bg-white/12 transition">
          <Icon name="chevron" className="h-5 w-5 rotate-180" />
        </button>
      </div>
      <div className="pt-2 text-center">
        {/* The two parties, overlapping — one glance at who is paying whom.
            A photo whenever we have one; an initial only as the fallback. */}
        <div className="mb-4 flex items-center justify-center">
          {([true, false] as const).map((isMe, i) => {
            const photo = isMe ? userImageUrl : rPhoto;
            const initial = (isMe ? (userName || 'M') : (name || 'M'))[0].toUpperCase();
            return (
              <span key={i}
                className="grid h-14 w-14 place-items-center overflow-hidden rounded-full border-2 border-white/85 bg-white/20 text-[13px] font-extrabold text-white"
                style={i === 1 ? { marginInlineStart: -12 } : undefined}>
                {photo
                  ? <img src={photo} alt="" className="h-full w-full object-cover" />
                  : initial}
              </span>
            );
          })}
        </div>
        <div className="text-[13px] text-white/85">{ar ? 'الإرسال إلى' : 'Sending to'} <span className="font-bold text-white">{name}</span></div>
        <div className="money mt-2 text-[40px] font-extrabold leading-none tracking-tight text-white">
          {fmtMinor(flow.amountMinor)} <span className="align-top text-[20px] font-bold opacity-80">LYD</span>
        </div>
        {flow.note && <div className="mt-2 text-[13px] text-white/75">{flow.note}</div>}
      </div>
      <div className="mt-7 rounded-2xl bg-white px-4 shadow-[0_12px_32px_rgba(20,45,115,.16)]">
        <div className="flex items-center justify-between border-b border-line2 py-3.5 text-[13.5px]">
          <span className="text-ink3">{t('recipient')}</span><span className="font-bold text-ink">{name}</span>
        </div>
        <div className="flex items-center justify-between border-b border-line2 py-3.5 text-[13.5px]">
          <span className="text-ink3">{ar ? 'الوصول' : 'Arrives'}</span><span className="font-bold text-ink">{ar ? 'فوراً' : 'Instantly'}</span>
        </div>
        <div className="flex items-center justify-between border-b border-line2 py-3.5 text-[13.5px]">
          <span className="text-ink3">{t('fee')}</span>
          <span className="money font-bold text-ink">{fmtMinor(fee)} <span className="text-[0.62em] text-ink3">LYD</span></span>
        </div>
        <div className="flex items-center justify-between py-4">
          <span className="font-bold text-ink">{t('total')}</span>
          <span className="money text-[17px] font-extrabold text-ink">{fmtMinor(flow.amountMinor + fee)} <span className="text-[0.62em] text-ink3">LYD</span></span>
        </div>
      </div>
      {flow.error && <div className="mt-4 rounded-2xl bg-white/95 px-3 py-2.5 text-[13px] font-bold text-danger">{flow.error}</div>}
      <div className="mt-auto pt-8">
        <SlideToPay onComplete={completeSwipe} dir={ar ? 'rtl' : 'ltr'}
          label={big ? t('slideToPay') : t('swipeHint')} />
      </div>
    </div>
  );
}
// ── 10. Confirmation ───────────────────────────────────────────────────────────
export function Confirm() {
  const { lang, lastReceipt, go, setTab, openReceipt, userImageUrl, userName } = useApp();
  const t = makeT(lang);
  const ar = lang === 'ar';
  const r = lastReceipt?.recipient as any;
  const rPhoto: string | null = r?.imageUrl ?? null;
  const party = (photo: string | null, initial: string) =>
    photo
      ? <img src={photo} alt="" className="h-11 w-11 rounded-full object-cover" />
      : <span className="grid h-11 w-11 place-items-center rounded-full bg-white/15 text-[15px] font-bold text-white/80">{initial}</span>;
  // Success state: dark, a halo, and nothing else. The only actions are the
  // receipt (primary) and going home.
  return (
    <div className="-mx-4 flex min-h-dvh flex-col items-center justify-center bg-dark px-5 pb-[calc(2.5rem+env(safe-area-inset-bottom))] text-center text-white sm:-mx-6">
      <div className="relative mb-6 grid h-[130px] w-[130px] place-items-center">
        <span className="sent-halo" />
        <span className="grid h-[78px] w-[78px] place-items-center rounded-full grad-blue text-white shadow-[0_0_0_12px_rgba(64,123,245,.18),0_12px_30px_rgba(45,98,236,.5)]">
          <Icon name="check" className="h-8 w-8" />
        </span>
      </div>
      <h2 className="text-[24px] font-extrabold text-white">{t('success')}</h2>
      <div className="money mt-2 text-[42px] font-extrabold tracking-tight text-white">
        {fmtMinor(lastReceipt?.amountMinor ?? 0)} <span className="align-top text-[20px] font-bold text-ondark3">LYD</span>
      </div>
      <div className="mt-1 text-[14px] text-ondark2">{ar ? 'إلى' : 'to'} {r?.name || '—'}</div>
      <div className="mt-6 flex items-center justify-center gap-2">
        {party(userImageUrl, (userName || 'M')[0].toUpperCase())}
        <span className="h-2 w-11 border-t-2 border-dashed border-brand2" />
        {party(rPhoto, (r?.name || 'M')[0].toUpperCase())}
      </div>
      <div className="mt-8 w-full max-w-[320px] space-y-3">
        <Button onClick={() => openReceipt(lastReceipt)}>{ar ? 'عرض الإيصال' : 'View receipt'}</Button>
        <Button variant="secondary" onClick={() => { setTab('card'); go('home'); }}>{t('done')}</Button>
      </div>
    </div>
  );
}
// ── 11. Activity row ───────────────────────────────────────────────────────────
/**
 * One transaction card.
 *
 * Redesigned from the old single-line row: the name, the amount and the status
 * were all crammed onto two lines, which made a 20-item feed unreadable at a
 * glance. The hierarchy is now:
 *   WHO (bold)          → what happened (small chip) → when (muted)
 *   AMOUNT (bold, tabular) → STATUS (pill, word + colour)
 * The amount column is fixed-width and right-aligned so the eye scans down the
 * right edge and reads a balance trend without reading every row.
 */
export function ActivityRow({ a, lang, onClick }: { a: Activity; lang: 'en' | 'ar'; onClick: () => void }) {
  const t = makeT(lang);
  const ar = lang === 'ar';
  const label = a.kind === 'wallet_transfer' ? (a.direction === 'in' ? t('received') : t('sent'))
    : a.kind === 'topup' ? t('topUp') : a.kind === 'refund' ? (ar ? 'استرداد' : 'Refund') : (ar ? 'دفع' : 'Payment');
  const who = a.counterparty?.name || (a.kind === 'topup' ? (ar ? 'بنك / شحن' : 'Bank / top-up') : 'Miirra');
  const incoming = a.direction === 'in';
  return (
    <Card onClick={onClick} className="flex items-center gap-3 !rounded-2xl !p-3.5">
      {/* The other person's photo when we have one; otherwise the direction
          disc (brand for out, success for in). Colour is never the only
          signal either way — the row also carries the "Sent"/"Received" word
          and the +/− sign on the amount. */}
      {a.counterparty?.imageUrl ? (
        <img src={a.counterparty.imageUrl} alt=""
          className="h-10 w-10 flex-shrink-0 rounded-full object-cover" />
      ) : (
        <span className={`grid h-10 w-10 flex-shrink-0 place-items-center rounded-full ${
          incoming ? 'bg-successsoft text-success' : 'bg-brandsoft text-brand'}`}>
          <Icon name={incoming ? 'down' : 'up'} className="h-5 w-5" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-bold leading-tight text-ink">{who}</span>
        <span className="mt-1.5 flex items-center gap-1.5">
          <span className="shrink-0 rounded-md bg-canvas px-1.5 py-[3px] text-[10px] font-bold uppercase tracking-wide text-ink2">{label}</span>
          <span className="whitespace-nowrap text-[11px] font-medium tabular-nums text-ink3" dir="ltr">{exactStamp(a.createdAt, ar)}</span>
        </span>
      </span>
      <span className="flex w-[104px] flex-shrink-0 flex-col items-end gap-1.5">
        <span className={`text-[15px] font-extrabold leading-none tabular-nums ${incoming ? 'text-success' : 'text-ink'}`}>
          {incoming ? '+' : '−'}{fmtMinor(a.amountMinor)}
          <span className="ms-0.5 text-[0.7em] font-semibold text-ink3">LYD</span>
        </span>
        <StatusPill status={a.status} pending={a.pending} lang={lang} />
      </span>
    </Card>
  );
}
// ── 12. Receipt / mesh sync ─────────────────────────────────────────────────────
export function Receipt() {
  const { lang, lastReceipt, go, showToast, setTab, userImageUrl } = useApp();
  const t = makeT(lang);
  const ar = lang === 'ar';
  const r = lastReceipt?.recipient as any;
  const rPhoto: string | null = r?.imageUrl ?? null;
  const rows: Array<[string, string]> = [
    [ar ? 'المبلغ' : 'Amount', fmtMinor(lastReceipt?.amountMinor ?? 0) + ' LYD'],
    [t('fee'), '0.00 LYD'],
    [t('total'), fmtMinor(lastReceipt?.amountMinor ?? 0) + ' LYD'],
    [ar ? 'المستلم' : 'Recipient', r?.name || '—'],
    [ar ? 'التاريخ والوقت' : 'Date & time', lastReceipt?.createdAt ? exactStamp(lastReceipt.createdAt, ar) : '—'],
    [t('status'), lastReceipt?.step === 'done' ? (ar ? 'مكتملة' : 'Completed') : (ar ? 'قيد التنفيذ' : 'Pending')],
  ];

  const downloadReceiptPdf = () => {
    const amount = fmtMinor(lastReceipt?.amountMinor ?? 0) + ' LYD';
    const lines = [
      { text: 'Miirra Pay', size: 20, bold: true, gap: 6 },
      { text: ar ? 'إيصال' : 'Receipt', size: 11, gap: 2 },
      { text: amount, size: 22, bold: true, gap: 20 },
      { text: r?.name || '—', size: 11, gap: 4 },
      ...(lastReceipt?.createdAt ? [{ text: exactStamp(lastReceipt.createdAt, ar), size: 11, gap: 4 }] : []),
      ...(lastReceipt?.txId ? [{ text: lastReceipt.txId, size: 8, gap: 12 }] : []),
      { text: ar ? 'التفاصيل' : 'Transaction details', size: 12, bold: true, gap: 24 },
      ...rows.map(([k, v]) => ({ text: k + ': ' + v, size: 10, gap: 9 })),
      { text: 'Miirra Pay - LYD', size: 8, gap: 34 },
    ];
    downloadBlob(buildReceiptPdf(lines), 'Miirra-Receipt-' + (lastReceipt?.txId ?? 'tx') + '.pdf');
    showToast(ar ? 'تم التنزيل' : 'Downloaded');
  };

  return (
    <div className="grad-receipt -mx-4 flex min-h-dvh flex-col text-white sm:-mx-6">
      <div className="px-5 pt-[calc(6px+env(safe-area-inset-top))]">
        <div className="mb-3 flex items-center justify-between">
          <button onClick={() => { setTab('activity'); go('home'); }} aria-label="Back"
            className="grid h-11 w-11 place-items-center rounded-full bg-white/16 text-white active:scale-95 transition">
            <Icon name="chevron" className="h-5 w-5 rotate-180" />
          </button>
          <span className="text-[17px] font-bold">{t('receipt')}</span>
          <span className="h-9 w-9" />
        </div>
      </div>
      <div className="flex flex-1 flex-col justify-between rounded-t-[28px] bg-white px-5 pb-8 pt-7 text-ink">
        <div>
          <div className="text-center">
            <div className="mx-auto mb-3 grid h-14 w-14 place-items-center overflow-hidden rounded-full bg-successsoft text-success">
              {rPhoto
                ? <img src={rPhoto} alt="" className="h-full w-full object-cover" />
                : <Icon name="check" className="h-7 w-7" />}
            </div>
            <div className="text-[13px] font-medium text-ink2">{r?.name || '—'}</div>
            <div className="money mt-1 text-[36px] font-extrabold tracking-tight text-ink">
              {fmtMinor(lastReceipt?.amountMinor ?? 0)} <span className="align-top text-[20px] font-bold text-ink3">LYD</span>
            </div>
            {lastReceipt?.txId && <div className="mt-1.5 text-[12px] text-ink3" dir="ltr">{lastReceipt.txId}</div>}
          </div>
          <div className="mt-6 border-t border-line pt-5">
            <div className="mb-4 text-[15px] font-extrabold text-ink">{ar ? 'تفاصيل العملية' : 'Transaction details'}</div>
            <div className="grid grid-cols-2 gap-x-5 gap-y-4">
              {rows.map(([k, v]) => (
                <div key={k}>
                  <div className="mb-1 text-[12px] text-ink3">{k}</div>
                  <div className="text-[13.5px] font-bold text-ink">{v}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="mt-7">
          <Button onClick={downloadReceiptPdf}>
            <Icon name="download" className="h-4 w-4" /> {ar ? 'تنزيل PDF' : 'Download PDF'}
          </Button>
        </div>
        <div className="mt-2.5 flex items-center gap-3">
          <Button variant="dark" onClick={() => shareReceipt(lastReceipt, showToast, t)}>
            <Icon name="share" className="h-4 w-4" /> {t('share')}
          </Button>
          <Button onClick={() => { setTab('card'); go('home'); }}>{t('close')}</Button>
        </div>
      </div>
    </div>
  );
}
// ── 13. Checkout (pay.miirra.com) ───────────────────────────────────────────────
export function Checkout() {
  const { lang, initiatePayment, go } = useApp();
  const t = makeT(lang);
  const ar = lang === 'ar';
  const amountMinor = toMinor(128.5);
  return (
    <Screen title={t('checkout')} back={() => go('home')}>
      <Card>
        <div className="flex items-center gap-3">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-brandsoft text-2xl">🍜</span>
          <span className="flex-1">
            <span className="block font-bold text-ink">Nour's Kitchen</span>
            <span className="block text-[12px] text-ink2">{ar ? 'طلب #4821 · استلام' : 'Order #4821 · pickup'}</span>
          </span>
          <Money minor={amountMinor} className="font-extrabold" />
        </div>
      </Card>
      <Card className="mt-3">
        <div className="flex items-center justify-between text-[13px]"><span className="text-ink2">{ar ? 'المجموع الفرعي' : 'Subtotal'}</span><Money minor={amountMinor - 300} /></div>
        <div className="my-2 flex items-center justify-between text-[13px]"><span className="text-ink2">{ar ? 'التوصيل' : 'Delivery'}</span><Money minor={300} /></div>
      </Card>
      <div className="mt-6">
        <SlideToPay dir={ar ? 'rtl' : 'ltr'} label={t('slideToPay')}
          onComplete={() => initiatePayment({ amountMinor, recipient: { name: "Nour's Kitchen" }, note: 'Order #4821', source: 'checkout' })} />
      </div>
    </Screen>
  );
}
// ── 14. Request money ───────────────────────────────────────────────────────────
export function RequestScreen() {
  const { lang, go, userName, userId, showToast } = useApp();
  const t = makeT(lang);
  const ar = lang === 'ar';
  const [amount, setAmount] = useState('');
  const link = `miirra-pay:/@${userId || userName}`;
  return (
    <Screen title={ar ? 'طلب أموال' : 'Request money'} back={() => go('keypad')}>
      <Card className="text-center">
        <div className="mx-auto mb-3 h-56 w-56 rounded-2xl bg-white p-4 border border-line"><QRCodeSVG value={link} size={192} /></div>
        <div className="font-bold text-ink" dir="ltr">@{userName}</div>
        <div className="text-[12px] text-ink2">{ar ? 'شارك رمزك أو الرابط لتستلم' : 'Share your QR or link to get paid'}</div>
      </Card>
      <div className="mt-4"><Input label={ar ? 'المبلغ المطلوب (اختياري)' : 'Amount to request (optional)'} value={amount} onChange={setAmount} inputMode="decimal" placeholder="0.00" /></div>
      <Button onClick={() => { navigator.clipboard?.writeText(link); showToast(t('copied')); }}><Icon name="copy" className="h-4 w-4" /> {t('copyLink')}</Button>
    </Screen>
  );
}
// ── 15. Verify identity (Didit) ─────────────────────────────────────────────────
export function VerifyScreen() {
  const { lang, go, userId, balance, refresh, showToast } = useApp();
  const t = makeT(lang);
  const ar = lang === 'ar';
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState<{ id?: string; url?: string } | null>(null);
  const [note, setNote] = useState('');
  const [waiting, setWaiting] = useState(false);
  const verified = !!balance?.kyc?.verified;
  const start = async () => {
    setBusy(true); setNote('');
    try {
      const s = await api.verificationSession({ vendorId: userId || 'miirra-user' });
      setSession({ id: s.id || s.sessionId || s.diditSessionId, url: s.url });
      if (s.url) {
        setWaiting(true);
        window.open(s.url, '_blank', 'noopener');
      } else setNote(ar ? 'لم تُرجع جلسة.' : 'No verification session returned.');
    } catch (e: any) {
      const raw = e?.message || '';
      const cfgErr = /workflow|didit|not configured|no_workflow|api key/i.test(raw);
      setNote(cfgErr ? (ar ? 'التحقق غير مفعّل بعد.' : 'Verification isn’t configured yet.') : raw);
    } finally { setBusy(false); }
  };

  // The verification happens in the provider's own tab, and the result arrives
  // as a webhook to the worker — this tab is never redirected back. Without
  // polling, the app sat on this screen showing "not verified" until the user
  // manually refreshed, which is exactly what happened. Poll while a session is
  // outstanding, and also refresh the moment this tab regains focus.
  useEffect(() => {
    if (!waiting || verified) return;
    let stopped = false;
    const poll = async () => { if (!stopped) { try { await refresh(); } catch { /* retry next tick */ } } };
    const id = window.setInterval(poll, 3000);
    poll();
    const onFocus = () => poll();
    window.addEventListener('focus', onFocus);
    return () => {
      stopped = true;
      window.clearInterval(id);
      window.removeEventListener('focus', onFocus);
    };
  }, [waiting, verified, refresh]);
  return (
    <Screen title={ar ? 'التحقق من الهوية' : 'Verify identity'} back={() => go('home')}>
      <Card className="text-center">
        <span className={`mx-auto mb-3 grid h-20 w-20 place-items-center rounded-full ${verified ? 'bg-successsoft text-success' : 'bg-brandsoft text-brand'}`}>
          <Icon name={verified ? 'check' : 'face'} className="h-10 w-10" />
        </span>
        <div className="text-[16px] font-bold text-ink">{verified ? (ar ? 'تم التحقق' : 'Verified') : (ar ? 'لنتأكّد أنّها أنت' : 'Let’s confirm it’s you')}</div>
        <p className="mt-1 text-[13px] text-ink2">{verified ? (ar ? 'شكراً لك — حدودك أعلى الآن.' : 'Thanks — your limits are lifted.') : (ar ? 'خطوة سريعة وآمنة عبر Didit — نحو دقيقتين. يرفع حد 299 د.ل / 24 ساعة.' : 'A quick, secure step via Didit — about 2 minutes. It lifts the 299 LYD / 24h limit.')}</p>
      </Card>
      {!verified && (
        <>
          {waiting ? (
            <Card className="mt-4">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-full bg-brandtint text-brand">
                  <Spinner className="h-5 w-5" />
                </span>
                <span className="flex-1">
                  <span className="block text-[14px] font-bold text-ink">{ar ? 'بانتظار نتيجة التحقق' : 'Waiting for verification'}</span>
                  <span className="mt-0.5 block text-[12px] text-ink2">
                    {ar
                      ? 'أكملت الخطوة في التبويب الآخر؟ نحدّث هنا تلقائياً — لا حاجة لإعادة التحميل.'
                      : 'Finish the step in the other tab. This screen updates by itself — no refresh needed.'}
                  </span>
                </span>
              </div>
              <div className="mt-3 flex gap-2">
                <Button variant="secondary" onClick={async () => { await refresh(); showToast(t('refresh')); }}>{ar ? 'تحديث الآن' : 'Check now'}</Button>
                <Button variant="ghost" onClick={() => setWaiting(false)}>{ar ? 'إلغاء' : 'Cancel'}</Button>
              </div>
            </Card>
          ) : (
            <div className="mt-4"><Button onClick={start} disabled={busy}>{busy && <Spinner className="h-4 w-4" />} {ar ? 'تحقق الآن · دقيقتان' : 'Verify now · about 2 min'}</Button></div>
          )}
          {session?.id && (
            <Card className="mt-3">
              <div className="text-[12px] font-semibold text-ink2">{ar ? 'جلسة التحقق' : 'Verification session'}</div>
              <div className="mt-1 truncate font-mono text-[14px] text-ink" dir="ltr">{session.id}</div>
              {session.url && <a href={session.url} target="_blank" className="mt-2 inline-block text-[13px] font-bold text-brand underline">{ar ? 'فتح رابط التحقق' : 'Open verification link'}</a>}
            </Card>
          )}
          {note && <div className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-[13px] font-medium text-amber-700">{note}</div>}
        </>
      )}
      {verified && (
        <div className="mt-5 space-y-3">
          <div className="flex items-center justify-center gap-2 rounded-2xl bg-successsoft px-4 py-3">
            <Icon name="check" className="h-5 w-5 text-success" />
            <span className="text-[14px] font-bold text-success">
              {ar ? 'هويّتك موثّقة — شكراً لك!' : 'Identity verified — thank you!'}
            </span>
          </div>
          <Button onClick={() => go('home')}>{t('done')}</Button>
        </div>
      )}
    </Screen>
  );
}
// ── 16. Account (Clerk UserProfile + Miirra panel) ──────────────────────────────
export function AccountScreen() {
  const { lang, go } = useApp();
  const ar = lang === 'ar';
  return (
    <div className="px-1 pb-28">
      <div className="mb-4 flex items-center gap-2">
        <button onClick={() => go('home')} className="grid h-10 w-10 place-items-center rounded-full border border-line bg-white"><Icon name="back" className="h-5 w-5" /></button>
        <h2 className="text-lg font-bold text-ink">{ar ? 'الحساب' : 'Account'}</h2>
      </div>
      {/* Clerk's own profile editor only exists inside a ClerkProvider. Rendering it
          unconditionally crashed the whole Account screen in a build with no
          Clerk key, which also took the Miirra account panel down with it. */}
      {/* Clerk's own profile editor renders only inside a real Clerk
          session. A Clerk-configured build can still be driven by the dev
          gate (no token), and <UserProfile/> throws for that case. */}
      {clerkConfigured() && !!getToken() && <UserProfile routing="hash" />}
      <div className="mt-4"><ManageCard embedded /></div>
    </div>
  );
}
// ── 17. Miirra panel (plans / language / sign out) ───────────────────────────────
export function ManageCard({ embedded = false }: { embedded?: boolean } = {}) {
  const { lang, setLang, go, cardTier, setCardTier, userName, userImageUrl, balance, signOut, userId } = useApp();
  const t = makeT(lang);
  const ar = lang === 'ar';
  const [showMax, setShowMax] = useState(false);
  const inner = (
    <>
      <Card className="mb-3">
        <div className="text-[12px] font-semibold text-ink2">{ar ? 'الحساب' : 'Account'}</div>
        <div className="mt-0.5 flex items-center gap-3">
          <VerifiedAvatar name={userName} imageUrl={userImageUrl} verified={!!balance?.kyc?.verified} size={44} />
          <div className="min-w-0">
            <div className="truncate text-[16px] font-bold text-ink">{userName}</div>
            {userId && <div className="truncate text-[12px] text-ink2" dir="ltr">{userId}</div>}
            {balance?.kyc?.verified ? (
              <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-successsoft px-2 py-0.5 text-[10px] font-bold text-success">
                <Icon name="check" className="h-3 w-3" /> {ar ? 'موثّق' : 'Verified'}
              </div>
            ) : (
              <button onClick={() => go('verify')} className="mt-1 inline-flex items-center gap-1 rounded-full bg-brandtint px-2 py-0.5 text-[10px] font-bold text-brand">
                {ar ? 'تحقّق من هويتك' : 'Verify identity'}
              </button>
            )}
          </div>
        </div>
      </Card>
      <div className="mb-2 px-1 text-[13px] font-semibold text-ink2">{ar ? 'خطط ميرا' : 'Miirra plans'}</div>
      <div className="grid grid-cols-2 gap-3">
        <TierCard tier="standard" active={cardTier === 'standard'} onClick={() => setCardTier('standard')} lang={lang} />
        <TierCard tier="plus" active={cardTier === 'plus'} onClick={() => setCardTier('plus')} lang={lang} />
      </div>
      <button onClick={() => setShowMax((s) => !s)} className="mt-2 flex w-full items-center justify-between rounded-2xl border border-line bg-white px-4 py-3 text-[13px] font-semibold text-ink2">
        <span>{t('needMore')}</span><Icon name="chevron" className={`h-4 w-4 transition ${showMax ? 'rotate-90' : ''}`} />
      </button>
      {showMax && <div className="mt-2"><TierCard tier="max" active={cardTier === 'max'} onClick={() => setCardTier('max')} lang={lang} /></div>}
      <Card className="mt-3 flex items-center justify-between">
        <div className="text-[14px] font-semibold text-ink">{ar ? 'اللغة' : 'Language'}</div>
        <div className="flex gap-1 rounded-full border border-line p-1">
          <button onClick={() => setLang('en')} className={`min-h-[36px] rounded-full px-3 text-[12px] font-semibold ${lang === 'en' ? 'bg-brand text-white' : 'text-ink2'}`}>English</button>
          <button onClick={() => setLang('ar')} className={`min-h-[36px] rounded-full px-3 text-[12px] font-semibold ${lang === 'ar' ? 'bg-brand text-white' : 'text-ink2'}`}>العربية</button>
        </div>
      </Card>
      <button onClick={signOut} className="mt-3 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border border-dangersoft bg-dangersoft px-3 text-[14px] font-semibold text-danger">
        <Icon name="out" className="h-4 w-4" /> {ar ? 'تسجيل الخروج' : 'Sign out'}
      </button>
    </>
  );
  if (embedded) return <div className="pb-2">{inner}</div>;
  return <Screen title={ar ? 'الحساب والبطاقة' : 'Account & card'} back={() => go('home')}>{inner}</Screen>;
}
function TierCard({ tier, active, onClick, lang }: { tier: CardTier; active: boolean; onClick: () => void; lang: 'en' | 'ar' }) {
  const t = makeT(lang);
  const ar = lang === 'ar';
  const name = tier === 'standard' ? t('standard') : tier === 'plus' ? t('plus') : t('max');
  const price = tier === 'standard' ? t('free') : tier === 'plus' ? '15.00 ' + t('perMonth') : '40.00 ' + t('perMonth');
  const perks = tier === 'standard'
    ? (ar ? 'توصيل 3 د.ل · رسوم سلة 2 د.ل' : '3 LYD delivery · 2 LYD basket fee')
    : tier === 'plus'
    ? (ar ? 'إعفاء السلة · توصيلان مجانيان · 1% كاش باك' : 'No basket fee · 2 free deliv · 1% cashback')
    : (ar ? 'كل مزايا بلس · 4 توصيلات · 1.5% كاش باك' : 'All Plus · 4 free deliv · 1.5% cashback');
  return (
    <button onClick={onClick} className={`rounded-2xl border bg-white p-4 text-start transition ${active ? 'border-brand' : 'border-line'}`}>
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-bold text-ink">{name}</span>
        {active && <span className="grid h-5 w-5 place-items-center rounded-full bg-brand text-white"><Icon name="check" className="h-3.5 w-3.5" /></span>}
      </div>
      <div className="mt-1 text-[15px] font-extrabold text-ink">{price}</div>
      <div className="mt-1 text-[11px] leading-snug text-ink2">{perks}</div>
    </button>
  );
}
// ── helpers ──────────────────────────────────────────────────────────────────────
export function Screen({ title, back, children }: { title: string; back: () => void; children: React.ReactNode }) {
  return (
    // Every reading surface gets the light canvas explicitly. Without it the
    // screen falls through to the dark money-flow body and the title renders
    // dark-on-dark (seen on the Verify screen).
    <div className="min-h-full bg-canvas px-4 pb-32 pt-[calc(8px+env(safe-area-inset-top))]">
      <div className="mb-4 flex items-center gap-2.5">
        <button onClick={back} aria-label="Back"
          className="grid h-11 w-11 flex-shrink-0 place-items-center rounded-full border border-line bg-white text-ink active:scale-95 transition">
          <Icon name="chevron" className="h-5 w-5 rotate-180" />
        </button>
        <h2 className="truncate text-[19px] font-extrabold tracking-tight text-ink">{title}</h2>
      </div>
      {children}
    </div>
  );
}
function useCamera() {
  const ref = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<'idle' | 'on' | 'denied'>('idle');
  useEffect(() => {
    let stream: MediaStream | null = null;
    let cancelled = false;
    (async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (cancelled) { s.getTracks().forEach((t) => t.stop()); return; }
        stream = s;
        if (ref.current) { ref.current.srcObject = s; await ref.current.play().catch(() => {}); }
        setState('on');
      } catch { if (!cancelled) setState('denied'); }
    })();
    return () => { cancelled = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return { ref, state };
}
async function detectQr(video: HTMLVideoElement | null): Promise<string | null> {
  if (!video) return null;
  const BD = (window as any).BarcodeDetector;
  if (BD) { try { const bd = new BD({ formats: ['qr_code'] }); const codes = await bd.detect(video); if (codes?.[0]?.rawValue) return codes[0].rawValue; } catch { /* fall through */ } }
  if (video.videoWidth) {
    try {
      const jsQR = (await import('jsqr')).default;
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth; canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d')!; ctx.drawImage(video, 0, 0);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(img.data, img.width, img.height);
      if (code?.data) return code.data;
    } catch { /* ignore */ }
  }
  return null;
}
async function ocrText(video: HTMLVideoElement | null): Promise<string> {
  if (!video) return '';
  const { createWorker } = await import('tesseract.js');
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth || 640;
  canvas.height = video.videoHeight || 480;
  canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height);
  const worker = await createWorker('eng', 1, { workerPath: '/tesseract/worker.min.js', corePath: '/tesseract/', langPath: '/tesseract/lang' });
  try { const { data } = await worker.recognize(canvas); return data.text || ''; } finally { await worker.terminate(); }
}
function parseIban(text: string): string | null {
  const clean = text.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ');
  const m = clean.match(/LY\d{2}(?: ?[A-Z0-9]{4}){2,}(?: ?[A-Z0-9]{1,4})?/);
  return m ? m[0].replace(/ /g, '') : null;
}
/**
 * Exact local timestamp for a transaction record: hour, minute, second, the
 * date AND the year. "5m ago" is fine for a sub-line, but a money-movement
 * record has to be precise enough to reconcile against a bank or ledger
 * statement years later — so the year is always shown, never implied.
 *
 * Digits stay Latin in both languages (the money figures are Latin too), so a
 * timestamp is always unambiguous.
 */
function exactStamp(ms: number, ar = false): string {
  const d = new Date(ms);
  const loc = ar ? 'ar-LY-u-nu-latn' : 'en-GB';
  const time = d.toLocaleTimeString(loc, {
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  });
  const date = d.toLocaleDateString(loc, { day: '2-digit', month: 'short', year: 'numeric' });
  return time + ' · ' + date;
}
/**
 * A time-of-day greeting for the home header. It is the one piece of warmth a
 * wallet's first screen can carry, so it follows the clock rather than being a
 * fixed string.
 */
function greeting(ar: boolean): string {
  const h = new Date().getHours();
  if (h < 12) return ar ? 'صباح الخير' : 'Good morning';
  if (h < 17) return ar ? 'نهاراً سعيداً' : 'Good afternoon';
  return ar ? 'مساء الخير' : 'Good evening';
}
/** Relative time, localized. Arabic uses the short Arabic unit words. */
function timeAgo(ms: number, ar = false): string {
  const d = Math.max(0, Date.now() - ms);
  const m = Math.floor(d / 60000);
  if (m < 1) return ar ? 'الآن' : 'now';
  if (m < 60) return ar ? `قبل ${m} د` : m + 'm';
  const h = Math.floor(m / 60);
  if (h < 24) return ar ? `قبل ${h} س` : h + 'h';
  return ar ? `قبل ${Math.floor(h / 24)} ي` : Math.floor(h / 24) + 'd';
}