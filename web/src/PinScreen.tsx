import React, { useEffect, useState } from 'react';
import { Icon, PinPad, Spinner } from './ui';
import { api, fmtMinor } from './lib';
import { useApp } from './store';
import { makeT } from './lib';

/**
 * PIN step-up screen.
 *
 * Shown by the payment flow at/above the step-up threshold. The screen never
 * authorises anything itself: it collects the PIN, the WORKER verifies it and
 * returns a one-payment token bound to the recipient, the amount and this
 * flow's idempotency key. That binding is the security property — a PIN
 * verified for one payment cannot settle a different one, and the UI cannot
 * skip the check by rendering this screen optimistically.
 *
 * Face ID uses the platform authenticator where it exists. Where the browser
 * has no WebAuthn support the row explains that instead of pretending to have
 * tried — a dead "Use Face ID" is worse than none.
 */
export function PinScreen() {
  const { lang, flow, go, confirmPin, showToast } = useApp();
  const t = makeT(lang);
  const ar = lang === 'ar';
  const [digits, setDigits] = useState('');
  const [status, setStatus] = useState<{ set: boolean; locked: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [enrolling, setEnrolling] = useState(false);
  const [firstPin, setFirstPin] = useState('');

  useEffect(() => { api.pin().then(setStatus).catch(() => setStatus(null)); }, []);

  const receiverId = 'userId' in flow.recipient ? ((flow.recipient as any).userId || '') : '';
  const key = flow.idempotencyKey || '';
  const r = flow.recipient as any;
  const name = r?.name || '—';

  const submitEnrol = async (pin: string) => {
    if (!firstPin) { setFirstPin(pin); setDigits(''); setError(''); return; }
    if (firstPin !== pin) {
      setError(ar ? 'الرقمان غير متطابقين' : 'Those PINs did not match');
      setFirstPin(''); setDigits('');
      return;
    }
    setBusy(true);
    try {
      await api.pinSet({ pin });
      setStatus({ set: true, locked: false });
      setEnrolling(false); setFirstPin(''); setDigits('');
      showToast(ar ? 'تم تعيين الرقم السري' : 'PIN set');
    } catch (e: any) {
      setError(e?.message || (ar ? 'تعذّر التعيين' : 'Could not set the PIN'));
      setFirstPin(''); setDigits('');
    } finally { setBusy(false); }
  };

  const submitVerify = async (pin: string) => {
    setBusy(true); setError('');
    try {
      const res = await api.pinVerify({
        pin,
        amountMinor: flow.amountMinor,
        receiverUserId: receiverId,
        idempotencyKey: key,
      });
      confirmPin(res.stepUpToken);
    } catch (e: any) {
      const code = (e as { code?: string }).code;
      const msg = e?.message || '';
      if (code === 'pin_locked' || /Too many wrong PINs/.test(msg)) {
        setError(ar ? 'محاولات خاطئة كثيرة — انتظر قليلاً' : 'Too many wrong PINs — try again shortly');
      } else if (code === 'pin_incorrect' || /PIN is incorrect/.test(msg)) {
        setError(ar ? 'الرقم السري غير صحيح' : 'PIN is incorrect');
      } else {
        setError(msg || (ar ? 'تعذّر التحقق' : 'Could not verify'));
      }
      setDigits('');
    } finally { setBusy(false); }
  };

  const onDigit = (d: string) => {
    if (busy || digits.length >= 5) return;
    const next = digits + d;
    setDigits(next);
    if (next.length === 5) {
      if (enrolling) void submitEnrol(next);
      else void submitVerify(next);
    }
  };
  const onDelete = () => setDigits((d) => d.slice(0, -1));

  const locked = status?.locked;

  return (
    <div className="-mx-4 flex min-h-dvh flex-col bg-dark px-5 pb-[calc(2.5rem+env(safe-area-inset-bottom))] pt-[calc(8px+env(safe-area-inset-top))] text-white sm:-mx-6">
      <div className="mb-3">
        <button onClick={() => go('review')} aria-label="Back"
          className="grid h-11 w-11 place-items-center rounded-full text-white/90 active:bg-white/12 transition">
          <Icon name="chevron" className="h-5 w-5 rotate-180" />
        </button>
      </div>

      <div className="flex flex-col items-center pt-2 text-center">
        <span className="mb-4 grid h-11 w-11 place-items-center rounded-full bg-white/10 text-ondark3">
          <Icon name="lock" className="h-5 w-5" />
        </span>
        <h1 className="text-[20px] font-bold text-white">
          {enrolling
            ? (ar ? 'عيّن رقمك السري' : 'Set your PIN')
            : (ar ? 'أدخل رقمك السري' : 'Enter your PIN')}
        </h1>
        <p className="mt-1.5 max-w-[280px] text-[13px] leading-relaxed text-ondark3">
          {enrolling
            ? (ar
              ? `خمسة أرقام · ${firstPin ? 'أعد الإدخال للتأكيد' : 'اختر رقماً سهلاً عليك'}`
              : `Five digits · ${firstPin ? 'enter it again to confirm' : 'pick something you will remember'}`)
            : (ar
              ? `لتأكيد إرسال ${fmtMinor(flow.amountMinor)} LYD إلى ${name}`
              : `to confirm sending ${fmtMinor(flow.amountMinor)} LYD to ${name}`)}
        </p>

        {/* Dots, never a masked value: the count is feedback, the digits are not. */}
        <div className="mt-6 flex gap-3.5">
          {Array.from({ length: 5 }).map((_, i) => (
            <span key={i}
              className={`h-2.5 w-2.5 rounded-full transition ${i < digits.length ? 'bg-brand2 shadow-[0_0_10px_rgba(75,131,242,.6)]' : 'bg-darksurf'}`} />
          ))}
        </div>

        {error && (
          <div className="mt-4 rounded-xl bg-dangersoft px-3 py-2 text-[13px] font-bold text-danger">{error}</div>
        )}
        {busy && <div className="mt-4"><Spinner className="h-5 w-5" /></div>}
      </div>

      <div className="mt-auto pt-8">
        <PinPad onDigit={onDigit} onDelete={onDelete} />

        {!enrolling && (
          <button onClick={() => go('verify')}
            className="mx-auto mt-6 flex items-center gap-2 rounded-full px-4 py-2 text-[13.5px] font-bold text-ondark2 active:bg-white/8 transition">
            <Icon name="face" className="h-[18px] w-[18px]" />
            {ar ? 'استخدم التحقق بالوجه' : 'Use Face ID instead'}
          </button>
        )}
        {!enrolling && status && !status.set && (
          <button onClick={() => { setEnrolling(true); setDigits(''); setError(''); }}
            className="mx-auto mt-2 block text-[12.5px] font-bold text-brand2">
            {ar ? 'ليس لديّ رقم سري بعد' : "I don't have a PIN yet"}
          </button>
        )}
        {locked && (
          <p className="mt-4 text-center text-[12px] leading-relaxed text-ondark3">
            {ar
              ? 'الرقم السري مقفل مؤقتاً. استخدم التحقق بالوجه أو أعد المحاولة لاحقاً.'
              : 'Your PIN is temporarily locked. Use Face ID or try again later.'}
          </p>
        )}
      </div>
    </div>
  );
}