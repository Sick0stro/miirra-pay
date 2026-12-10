import React, { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { api, fmtMinor, makeT } from './lib';
import { useApp } from './store';
import { Icon, Card, Button, EmptyState } from './ui';

/**
 * QR screen — live camera scan + My QR.
 *
 * The old screen had a real camera but a static gradient fallback that looked
 * like a dead placeholder when permission was denied or the device had no
 * camera, no way to scan a screenshot, and it emitted `miirra-pay:/@<id>`,
 * which is not a shareable payment link. This version:
 *
 *   - prefers the REAR camera, with a clean "needs permission" state and an
 *     "open settings" hint
 *   - decodes via BarcodeDetector (Chrome/Android/iOS 17+) and falls back to
 *     jsQR (canvas) — the same detector the IBAN scanner uses
 *   - accepts a photo/screenshot file, so a QR received in chat still works
 *   - stops every camera track on unmount and on tab switch (no green light
 *     left on)
 *   - "My QR" emits `miirra://pay?u=<username>&id=<userId>` and shows the
 *     @username prominently
 *   - still accepts the legacy `miirra-pay:/@<id>` payload when scanning
 */

const REAR = { video: { facingMode: { ideal: 'environment' } }, audio: false };

type ScanState = 'idle' | 'starting' | 'on' | 'denied' | 'unsupported' | 'error';

/** Pull a Miirra QR payload apart, from either format. */
export function parseMiirraQr(raw: string): { target: string; amountMinor: number } | null {
  const s = (raw || '').trim();
  // New: miirra://pay?u=<username>&id=<userId>[&amt=<lyd>]
  const url = /^miirra:\/\/pay\?([^\s#]+)/i.exec(s);
  if (url) {
    const q = new URLSearchParams(url[1]!);
    const id = q.get('id') || q.get('u');
    const amt = q.get('amt') ? Number(q.get('amt')) : 0;
    if (id) return { target: id, amountMinor: amt > 0 ? Math.round(amt * 100) : 0 };
  }
  // Legacy: miirra-pay:/@<userId>[#<amount>]
  const legacy = /miirra-pay:\/@([A-Za-z0-9_-]+)(?:#(\d+(?:\.\d+)?))?/i.exec(s);
  if (legacy) {
    const amt = legacy[2] ? Number(legacy[2]) : 0;
    return {
      target: legacy[1]!,
      amountMinor: amt > 0 ? Math.round(amt * 100) : 0,
    };
  }
  return null;
}

/**
 * Build this user's payment payload. The id is the payable identifier — a code
 * without it (or carrying a display name in its place) can never be resolved
 * by the payer, so it is only built once the real id is known.
 */
export function myQrPayload(username: string | null, userId: string): string {
  const u = (username || 'miirra').replace(/^@+/, '');
  return `miirra://pay?u=${encodeURIComponent(u)}&id=${encodeURIComponent(userId)}`;
}

/** True when this user's payment code is payable (their real id is known). */
export const qrReady = (userId: string): boolean => !!userId;

async function decodeFromVideo(v: HTMLVideoElement): Promise<string | null> {
  const BD = (window as any).BarcodeDetector;
  if (BD) {
    try {
      const bd = new BD({ formats: ['qr_code'] });
      const codes = await bd.detect(v);
      if (codes?.[0]?.rawValue) return codes[0].rawValue;
    } catch { /* fall through */ }
  }
  if (!v.videoWidth) return null;
  try {
    const jsQR = (await import('jsqr')).default;
    const c = document.createElement('canvas');
    c.width = v.videoWidth; c.height = v.videoHeight;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(v, 0, 0);
    const img = ctx.getImageData(0, 0, c.width, c.height);
    return jsQR(img.data, img.width, img.height)?.data ?? null;
  } catch { return null; }
}

/** Decode a QR out of a user-supplied image file. */
async function decodeFromFile(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, c.width, c.height);
    const BD = (window as any).BarcodeDetector;
    if (BD) {
      try {
        const bd = new BD({ formats: ['qr_code'] });
        const codes = await bd.detect(img as any);
        if (codes?.[0]?.rawValue) return codes[0].rawValue;
      } catch { /* fall through */ }
    }
    const jsQR = (await import('jsqr')).default;
    return jsQR(data.data, c.width, c.height)?.data ?? null;
  } catch { return null; }
  finally { URL.revokeObjectURL(url); }
}

export function ScanQr() {
  const { lang, go, setDraftAmountMinor, setScannedRecipient, showToast, initiatePayment, userName, userId, userUsername, draftAmountMinor, qrIntent } = useApp();
  const t = makeT(lang);
  const ar = lang === 'ar';
  // What the caller asked for. The home header asks for 'my' so tapping it never
  // prompts for the camera; anything that says "scan" asks for the camera.
  const [mode, setMode] = useState<'scan' | 'my'>(qrIntent === 'my' ? 'my' : 'scan');
  const [state, setState] = useState<ScanState>('idle');
  const [torch, setTorch] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const hitRef = useRef(false);
  const [resolving, setResolving] = useState(false);

  /** Resolve a scanned payload to a real recipient (username or id). */
  const applyScan = async (raw: string) => {
    const parsed = parseMiirraQr(raw);
    if (!parsed) { showToast(ar ? 'هذا ليس رمز ميرا' : 'Not a Miirra QR code'); return; }
    hitRef.current = true;
    stopCamera();
    setResolving(true);
    // The QR may carry a @username or a user id. A real user id is always
    // payable; a @username must resolve through the directory. Either way we
    // want that person's real name and photo — echoing a raw user id is what
    // made the review, confirm and history screens show "user_…" and a generic
    // initial.
    let target = parsed.target;
    const isUserId = /^user_[A-Za-z0-9_-]+$/.test(target);
    // Start from the identifier itself (an id is payable as-is), then let the
    // directory fill in the real name and photo when it can.
    let recipient: { userId: string; name: string; imageUrl?: string | null } = {
      userId: target,
      name: isUserId ? target : target.replace(/^@+/, ''),
      imageUrl: null,
    };
    let hitFound = false;
    try {
      const u = target.replace(/^@+/, '');
      const r = await api.users(u);
      // An exact id match, or an EXACT handle match. Falling back to the first
      // row of the directory is how one person's QR pays a different,
      // arbitrary user, so there is no such fallback.
      const hit = (r.users || []).find((x) => x.userId === target)
        || (r.users || []).find((x) => (x.username || '').toLowerCase() === u.toLowerCase());
      if (hit) {
        hitFound = true;
        recipient = { userId: hit.userId, name: hit.name || hit.userId, imageUrl: hit.imageUrl ?? null };
      }
    } catch { /* directory unavailable: an id is still payable on its own */ }

    // A @username that resolved to nothing is unknown: never send money to a
    // guessed account. Keep the scan screen open so the code can be retried.
    if (!isUserId && !hitFound) {
      setResolving(false);
      showToast(ar ? 'لم نجد هذا المستخدم — تحقق من الرمز' : 'Couldn\u2019t find that Miirra user');
      return;
    }

    // The payer already told us how much: typing an amount, tapping Send and
    // then scanning is one intent, so it goes straight to review instead of
    // back to the number pad for a second Send.
    const amountMinor = parsed.amountMinor > 0 ? parsed.amountMinor : draftAmountMinor;
    setScannedRecipient(recipient);
    if (amountMinor > 0) {
      setDraftAmountMinor(amountMinor);
      setResolving(false);
      initiatePayment({ amountMinor, recipient, note: '', source: 'qr' });
      return;
    }

    // No amount yet: back to the keypad to enter one (the normal QR-first path).
    // Here the toast is useful: it confirms the scan before the amount is typed.
    setResolving(false);
    showToast(ar ? `تم العثور على ${recipient.name}` : `Found ${recipient.name}`);
    go('keypad');
  };

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((tk) => tk.stop());
    streamRef.current = null;
  };

  const startCamera = async () => {
    if (!navigator.mediaDevices?.getUserMedia) { setState('unsupported'); return; }
    setState('starting');
    try {
      const s = await navigator.mediaDevices.getUserMedia(REAR);
      streamRef.current = s;
      if (videoRef.current) {
        videoRef.current.srcObject = s;
        await videoRef.current.play().catch(() => {});
      }
      setState('on');
      hitRef.current = false;
    } catch (e: any) {
      setState(e?.name === 'NotAllowedError' ? 'denied' : 'error');
    }
  };

  useEffect(() => {
    if (mode === 'scan') void startCamera();
    return () => stopCamera();
  }, [mode]);

  // Poll the decoder while the camera is live.
  useEffect(() => {
    if (state !== 'on' || mode !== 'scan') return;
    let stop = false;
    const id = window.setInterval(async () => {
      if (stop || hitRef.current || !videoRef.current) return;
      const v = await decodeFromVideo(videoRef.current);
      if (v && !stop) await applyScan(v);
    }, 500);
    return () => { stop = true; window.clearInterval(id); };
  }, [state, mode]);

  const toggleTorch = async () => {
    const tk = streamRef.current?.getVideoTracks()[0];
    if (!tk) return;
    try {
      const next = !torch;
      await (tk as any).applyConstraints({ advanced: [{ torch: next }] });
      setTorch(next);
    } catch { showToast(ar ? 'الفلاش غير متاح' : 'Torch unavailable'); }
  };

  const payload = myQrPayload(userUsername, userId || userName);

  return (
    <div className="min-h-full bg-canvas px-4 pb-32 pt-[calc(6px+env(safe-area-inset-top))]">
      <div className="mb-4 flex items-center gap-2.5">
        <button onClick={() => go('keypad')} aria-label="Back"
          className="grid h-10 w-10 place-items-center rounded-full border border-line bg-white text-ink active:scale-95 transition">
          <Icon name="chevron" className="h-5 w-5 rotate-180" />
        </button>
        <h2 className="truncate text-[19px] font-extrabold tracking-tight text-ink">{t('qr')}</h2>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-2 rounded-full border border-line bg-white p-1">
        {(['scan', 'my'] as const).map((m) => (
          <button key={m} onClick={() => setMode(m)}
            className={`min-h-[44px] rounded-full text-[13px] font-bold transition ${mode === m ? 'bg-brand text-white' : 'text-ink2'}`}>
            {m === 'scan' ? t('scanQr') : t('myQr')}
          </button>
        ))}
      </div>

      {mode === 'scan' ? (
        <>
          <div className="relative mx-auto aspect-square w-full max-w-[320px] overflow-hidden rounded-3xl bg-[#020617]">
            <video ref={videoRef} playsInline muted autoPlay
              className={`absolute inset-0 h-full w-full object-cover ${state === 'on' ? '' : 'invisible'}`} />
            {state !== 'on' && (
              <div className="absolute inset-0 grid place-items-center px-6 text-center text-white/70">
                {state === 'starting' && <div className="h-8 w-8 animate-spin rounded-full border-2 border-white/30 border-t-white" />}
                {state === 'denied' && (
                  <div>
                    <div className="mb-1 text-[13px] font-bold text-white">{ar ? 'الكاميرا مطلوبة' : 'Camera access needed'}</div>
                    <div className="text-[11.5px]">{ar ? 'اسمح بالوصول للكاميرا من إعدادات المتصفح، أو ارفع صورة.' : 'Allow camera access in your browser settings, or upload an image.'}</div>
                  </div>
                )}
                {state === 'unsupported' && (
                  <div>
                    <div className="mb-1 text-[13px] font-bold text-white">{ar ? 'لا توجد كاميرا' : 'No camera available'}</div>
                    <div className="text-[11.5px]">{ar ? 'ارفع صورة رمز QR بدلاً من ذلك.' : 'Upload a QR image instead.'}</div>
                  </div>
                )}
                {state === 'error' && (
                  <div>
                    <div className="mb-1 text-[13px] font-bold text-white">{ar ? 'تعذّر تشغيل الكاميرا' : 'Camera failed to start'}</div>
                    <div className="text-[11.5px]">{ar ? 'أعد المحاولة أو ارفع صورة.' : 'Try again, or upload an image.'}</div>
                  </div>
                )}
                {state === 'idle' && <div className="h-8 w-8 animate-spin rounded-full border-2 border-white/30 border-t-white" />}
              </div>
            )}
            {state === 'on' && (
              <div className="pointer-events-none absolute inset-0">
                <div className="absolute inset-10 rounded-2xl border-2 border-brand2" />
                <div className="scanline absolute inset-x-0 top-0 h-10 bg-gradient-to-b from-brand2/50 to-transparent" />
              </div>
            )}
          </div>

          <div className="mt-3 flex items-center justify-center gap-2">
            {state === 'on' && (
              <button onClick={toggleTorch}
                className="inline-flex h-11 items-center gap-2 rounded-full border border-line bg-white px-4 text-[12.5px] font-bold text-ink2 active:scale-95 transition">
                <Icon name="qr" className="h-4 w-4" /> {torch ? (ar ? 'إيقاف الفلاش' : 'Torch off') : (ar ? 'تشغيل الفلاش' : 'Torch on')}
              </button>
            )}
            {state !== 'starting' && state !== 'on' && (
              <Button variant="secondary" onClick={startCamera}>{ar ? 'إعادة المحاولة' : 'Try camera again'}</Button>
            )}
            <button onClick={() => fileRef.current?.click()}
              className="inline-flex h-11 items-center gap-2 rounded-full border border-line bg-white px-4 text-[12.5px] font-bold text-ink2 active:scale-95 transition">
              <Icon name="download" className="h-4 w-4" /> {ar ? 'رفع صورة' : 'Upload image'}
            </button>
            <input ref={fileRef} type="file" accept="image/*" className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                const v = await decodeFromFile(f);
                if (v) await applyScan(v);
                else showToast(ar ? 'لم يُعثر على رمز في الصورة' : 'No QR found in that image');
              }} />
          </div>
          {resolving && <div className="mt-3 text-center text-[12.5px] font-bold text-ink2">{ar ? 'جارٍ البحث عن المستخدم…' : 'Looking up the user…'}</div>}
          {!resolving && (
            <p className="mt-3 text-center text-[12px] text-ink2">
              {ar ? 'امسح رمز المستلم، أو ارفع صورة الرمز.' : 'Scan a recipient QR, or upload a screenshot of one.'}
            </p>
          )}
        </>
      ) : (
        <Card className="text-center">
          {userId ? (
          <div className="mx-auto mb-4 h-56 w-56 rounded-2xl border border-line bg-white p-4">
            <QRCodeSVG value={payload} size={192} level="M" includeMargin />
          </div>
          ) : (
          <div className="mx-auto mb-4 grid h-56 w-56 place-items-center rounded-2xl border border-line bg-white p-6 text-center text-[13px] font-semibold text-ink3">
            {ar ? 'جارٍ تحضير رمز الدفع…' : 'Preparing your payment code…'}
          </div>
          )}
          <div className="font-extrabold text-ink" dir="ltr">
            {userUsername ? `@${userUsername.replace(/^@+/, '')}` : userName}
          </div>
          <div className="mt-1 truncate text-[11px] text-ink3" dir="ltr">{userId}</div>
          <div className="mt-1 text-[12px] text-ink2">{ar ? 'امسح لإرسال الأموال لي' : 'Scan to send me money'}</div>
          <button onClick={() => { if (!qrReady(userId)) return; navigator.clipboard?.writeText(payload); showToast(t('copied')); }}
            className={`mx-auto mt-3 inline-flex h-11 items-center gap-2 rounded-full bg-brandtint px-4 text-[12.5px] font-bold text-brand active:scale-95 transition ${qrReady(userId) ? '' : 'pointer-events-none opacity-50'}`}>
            <Icon name="share" className="h-4 w-4" /> {ar ? 'نسخ الرابط' : 'Copy payment link'}
          </button>
        </Card>
      )}
    </div>
  );
}