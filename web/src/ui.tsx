import React, { useEffect, useRef, useState } from 'react';
import { fmtMinor, type Lang } from './lib';

// ── Icons ────────────────────────────────────────────────────────────────────
export function Icon({ name, className = 'w-6 h-6' }: { name: string; className?: string }) {
  const p: Record<string, React.ReactNode> = {
    card: <><rect x="2.5" y="5" width="19" height="14" rx="3" /><path d="M2.5 10h19" /></>,
    home: <><path d="M3 11l9-8 9 8" /><path d="M5.5 10.5V20h13V10.5" /><path d="M10 20v-5h4v5" /></>,
    activity: <path d="M3 12h4l3 8 4-16 3 8h4" />,
    plus: <path d="M12 5v14M5 12h14" />,
    up: <path d="M12 19V5M5 12l7-7 7 7" />,
    down: <path d="M12 5v14M5 12l7 7 7-7" />,
    send: <><path d="M22 2 11 13" /><path d="M22 2 15 22l-4-9-9-4Z" /></>,
    scan: <><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" /><path d="M7 12h10" /></>,
    qr: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><path d="M14 14h3v3h-3zM20 14v.01M14 20v.01M20 20v.01M17 20h.01M20 17h.01" /></>,
    copy: <><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h8" /></>,
    camera: <><path d="M4 8h3l2-2h6l2 2h3v11H4z" /><circle cx="12" cy="13" r="3.2" /></>,
    torch: <path d="M12 2v6M8 8h8l-1 5H9zM10 13v7h4v-7" />,
    back: <path d="M15 5l-7 7 7 7" />,
    close: <path d="M6 6l12 12M18 6 6 18" />,
    del: <><path d="M9 5h11a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5-6 5-6z" /><path d="M12 9.5l5 5M17 9.5l-5 5" /></>,
    download: <><path d="M12 3v12M8 11l4 4 4-4" /><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" /></>,
    bank: <><path d="M3 9l9-6 9 6" /><path d="M5 9v9M9.5 9v9M14.5 9v9M19 9v9" /><path d="M3 20h18" /></>,
    bell: <><path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7" /><path d="M10 20a2 2 0 0 0 4 0" /></>,
    check: <path d="M4 12l5 5L20 6" />,
    face: <><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" /><path d="M9 10h.01M15 10h.01M9 15c1.5 1 4.5 1 6 0" /></>,
    lock: <><rect x="5" y="10" width="14" height="10" rx="2" /><path d="M8 10V8a4 4 0 0 1 8 0v2" /></>,
    wifi: <><path d="M2 8.5a16 16 0 0 1 20 0M5 12a11 11 0 0 1 14 0M8.5 15.5a6 6 0 0 1 7 0" /><path d="M12 19h.01" /></>,
    share: <><circle cx="6" cy="12" r="2.4" /><circle cx="18" cy="6" r="2.4" /><circle cx="18" cy="18" r="2.4" /><path d="M8.2 10.8l7.6-3.6M8.2 13.2l7.6 3.6" /></>,
    chevron: <path d="M9 6l6 6-6 6" />,
    user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></>,
    out: <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="M16 17l5-5-5-5" /><path d="M21 12H9" /></>,
    warn: <><path d="M12 3l9 18H3z" /><path d="M12 9v5M12 17h.01" /></>,
  };
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {p[name] || null}
    </svg>
  );
}

// ── Money (tabular numerals) ──────────────────────────────────────────────────
export function Money({ minor, className = '', showCurrency = true }: { minor: number; className?: string; showCurrency?: boolean }) {
  return <span className={`money ${className}`}>{fmtMinor(minor)}{showCurrency && <span className="opacity-60 text-[0.7em] font-semibold ms-1">LYD</span>}</span>;
}

// ── Button ─────────────────────────────────────────────────────────────────────
export function Button({ children, onClick, variant = 'primary', disabled, full = true, ariaLabel }: {
  children: React.ReactNode; onClick?: () => void; variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'dark';
  disabled?: boolean; full?: boolean; ariaLabel?: string;
}) {
  const styles: Record<string, string> = {
    primary: 'grad-blue text-white shadow-[0_8px_22px_rgba(45,98,236,.32)]',
    secondary: 'bg-white text-ink border border-line',
    ghost: 'bg-transparent text-ink2',
    danger: 'bg-dangersoft text-danger border border-transparent',
    dark: 'bg-[#111216] text-white',
  };
  return (
    <button onClick={onClick} disabled={disabled} aria-label={ariaLabel}
      className={`${full ? 'w-full ' : ''}min-h-[52px] rounded-2xl px-5 text-[15px] font-bold flex items-center justify-center gap-2 active:scale-[.98] transition disabled:opacity-40 ${styles[variant]}`}>
      {children}
    </button>
  );
}

// ── Input ──────────────────────────────────────────────────────────────────────
export function Input({ label, value, onChange, placeholder, type = 'text', error, prefix, suffix, inputMode, dir }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; type?: string;
  error?: string | null; prefix?: React.ReactNode; suffix?: React.ReactNode; inputMode?: string; dir?: string;
}) {
  return (
    <label className="block mb-3" dir={dir}>
      <span className="block mb-1.5 text-[12px] font-semibold text-ink2">{label}</span>
      <span className={`flex items-center gap-2 rounded-xl border bg-white px-3 ${error ? 'border-danger' : 'border-line'} focus-within:border-brand`}>
        {prefix}
        <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} type={type} inputMode={inputMode as any}
          className="min-h-[44px] w-full bg-transparent text-[16px] text-ink outline-none placeholder:text-ink3" />
        {suffix}
      </span>
      {error && <span className="mt-1 block text-[12px] font-medium text-danger">{error}</span>}
    </label>
  );
}

// ── Card ──────────────────────────────────────────────────────────────────────
export function Card({ children, className = '', onClick }: { children: React.ReactNode; className?: string; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div';
  return <Tag onClick={onClick} className={`card w-full text-start p-4 ${onClick ? 'active:scale-[.99] transition' : ''} ${className}`}>{children}</Tag>;
}

// ── ListRow ──────────────────────────────────────────────────────────────────
export function ListRow({ leading, title, meta, trailing, onClick }: {
  leading?: React.ReactNode; title: React.ReactNode; meta?: React.ReactNode; trailing?: React.ReactNode; onClick?: () => void;
}) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag onClick={onClick} className={`flex w-full items-center gap-3 bg-white border border-line rounded-2xl px-4 py-3 ${onClick ? 'active:scale-[.99] transition' : ''}`}>
      {leading}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold text-ink">{title}</span>
        {meta && <span className="block truncate text-[13px] text-ink2">{meta}</span>}
      </span>
      {trailing}
    </Tag>
  );
}

// ── Avatar ────────────────────────────────────────────────────────────────────
export function Avatar({ name, size = 40, imageUrl }: { name: string; size?: number; imageUrl?: string | null }) {
  const node = imageUrl
    ? <img className="h-full w-full rounded-full object-cover" alt="" src={imageUrl} />
    : <span className="grid h-full w-full place-items-center rounded-full bg-brandtint font-bold text-brand"
      style={{ fontSize: size * 0.4 }}>
      {(name || 'M')[0].toUpperCase()}
    </span>;
  return (
    <span className="flex-shrink-0" style={{ width: size, height: size }}>
      {node}
    </span>
  );
}

/**
 * The profile avatar with an optional VERIFIED ring.
 *
 * A completed identity check is an achievement the user should be able to see at
 * a glance — it is also what lifts their sending limits, so it is the single
 * most useful thing to put on their face. The badge is a word ("Verified")
 * rendered in the accessible label, never colour alone.
 */
export function VerifiedAvatar({
  name, imageUrl, verified, size = 40, ring = 2.5,
}: { name: string; imageUrl?: string | null; verified?: boolean; size?: number; ring?: number }) {
  return (
    <span className="relative inline-flex flex-shrink-0" style={{ width: size, height: size }}>
      <Avatar name={name} size={size} imageUrl={imageUrl} />
      {verified && (
        <span
          className="absolute -bottom-0.5 -right-0.5 grid place-items-center rounded-full bg-success text-white ring-2 ring-white"
          style={{ width: size * 0.42, height: size * 0.42 }}
          role="img" aria-label="Verified">
          <svg viewBox="0 0 24 24" fill="none" className="h-[62%] w-[62%]" stroke="currentColor" strokeWidth="3.4"
            strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5L20 6" /></svg>
        </span>
      )}
      {ring > 0 && !verified && (
        <span className="pointer-events-none absolute inset-0 rounded-full border border-black/5" style={{ borderWidth: ring }} />
      )}
    </span>
  );
}

// ── Contact tile (the horizontal "recent people" strip) ────────────────────────
/**
 * One tappable person in the recent strip: avatar + truncated name, stacked.
 * Used by Send-to; it replaces a vertical recents list, which buried the point
 * of "recent" under seven rows of white boxes.
 */
export function ContactTile({ name, imageUrl, sub, onClick, size = 52 }: {
  name: string; imageUrl?: string | null; sub?: string; onClick: () => void; size?: number;
}) {
  return (
    <button onClick={onClick}
      className="flex w-[64px] max-w-[64px] flex-shrink-0 flex-col items-center gap-1.5 active:scale-[.97] transition">
      <Avatar name={name} size={size} imageUrl={imageUrl} />
      <span className="w-full truncate text-center text-[12px] font-semibold text-ink">{name}</span>
      {sub && <span className="-mt-1.5 w-full truncate text-center text-[10px] font-medium text-ink3">{sub}</span>}
    </button>
  );
}

// ── Status pill ───────────────────────────────────────────────────────────────
/**
 * Money movement status as a pill with both a colour AND a word — never colour
 * alone. Money that is still in flight is deliberately NOT success-coloured.
 */
export function StatusPill({ status, pending, lang }: { status: string; pending?: boolean; lang: Lang }) {
  const s = (status || '').toLowerCase();
  const state: 'success' | 'danger' | 'warn' =
    s === 'completed' || s === 'confirmed' ? 'success'
      : s === 'declined' || s === 'rejected' || s === 'failed' ? 'danger'
        : 'warn';
  const cls = state === 'success' ? 'bg-successsoft text-success'
    : state === 'danger' ? 'bg-dangersoft text-danger'
      : 'bg-warnsoft text-warn';
  const label = state === 'success'
    ? (lang === 'ar' ? 'مكتملة' : 'Done')
    : state === 'danger'
      ? (lang === 'ar' ? 'مرفوضة' : 'Declined')
      : (lang === 'ar' ? 'قيد التنفيذ' : 'Pending');
  return (
    <span className={`inline-block rounded-full px-1.5 py-0.5 text-[10px] font-bold ${cls}`} title={status}>
      {pending && state !== 'danger' ? (lang === 'ar' ? 'قيد الانتظار' : 'Pending') : label}
    </span>
  );
}

// ── Chip ──────────────────────────────────────────────────────────────────────
export function Chip({ label, active, onClick }: { label: string; active?: boolean; onClick?: () => void }) {
  return (
    <button onClick={onClick} className={`shrink-0 rounded-full px-3.5 min-h-[36px] text-[13px] font-bold border transition ${active ? 'bg-brand text-white border-brand' : 'bg-white text-ink2 border-line'}`}>
      {label}
    </button>
  );
}

// ── Action tile (the Home 4-up action grid) ───────────────────────────────────
export function ActionTile({ icon, label, onClick, tone = 'brand', wide = false }: {
  icon: string; label: string; onClick: () => void;
  tone?: 'brand' | 'out' | 'in' | 'neutral';
  /** A wider, primary home-grid tile (2-up) rather than a compact 5-up one. */
  wide?: boolean;
}) {
  const ic = tone === 'out' ? 'bg-dangersoft text-danger'
    : tone === 'in' ? 'bg-successsoft text-success'
      : tone === 'neutral' ? 'bg-canvas text-ink2'
        : 'bg-brandtint text-brand';
  return (
    <button onClick={onClick}
      className={`flex ${wide ? 'flex-row items-center gap-3 px-4 py-4' : 'flex-col items-center gap-2 py-3.5 px-2'} rounded-2xl bg-white ${wide ? '' : 'shadow-[0_3px_10px_rgba(0,0,0,.04)]'} transition active:scale-[.97] active:bg-canvas`}>
      <span className={`grid ${wide ? 'h-10 w-10' : 'h-9 w-9'} flex-shrink-0 place-items-center rounded-full ${ic}`}>
        <Icon name={icon} className={wide ? 'h-5 w-5' : 'h-[17px] w-[17px]'} />
      </span>
      <span className={wide ? 'text-[15px] font-extrabold text-ink' : 'text-[12px] font-bold text-ink'}>{label}</span>
    </button>
  );
}

// ── Segmented pill ────────────────────────────────────────────────────────────
/** A control primitive. Miirra Pay is LYD-only by policy, so this is never
 *  wired to a currency switcher — it exists for tabs/segments on dark screens. */
export function SegPill({ options, value, onChange, className = '' }: {
  options: Array<{ value: string; label: string }>; value: string; onChange: (v: string) => void; className?: string;
}) {
  return (
    <div className={`curr-pill ${className}`} role="tablist">
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={value === o.value} className={value === o.value ? 'on' : ''}
          onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

// ── PIN pad ───────────────────────────────────────────────────────────────────
/** Circular 1–9 / 0 / delete pad, used on the dark PIN screen. */
export function PinPad({ onDigit, onDelete }: { onDigit: (d: string) => void; onDelete: () => void }) {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'];
  return (
    <div className="grid grid-cols-3 gap-x-6 gap-y-4 justify-items-center">
      {keys.map((k, i) => {
        if (k === '') return <span key={i} className="invisible" style={{ width: 64, height: 64 }} />;
        return (
          <button key={i} onClick={() => (k === 'del' ? onDelete() : onDigit(k))}
            aria-label={k === 'del' ? 'Delete' : k}
            className={`pc-key ${k === 'del' ? 'del' : ''}`}>
            {k === 'del' ? <Icon name="del" className="w-6 h-6" /> : k}
          </button>
        );
      })}
    </div>
  );
}

// ── Empty / Loading / Error states ──────────────────────────────────────────────
export function EmptyState({ icon = 'warn', title, sub, action }: { icon?: string; title: string; sub?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <span className="grid h-20 w-20 place-items-center rounded-full bg-brandtint text-brand mb-4"><Icon name={icon} className="w-9 h-9" /></span>
      <div className="text-[17px] font-bold text-ink">{title}</div>
      {sub && <div className="mt-1 max-w-[260px] text-[13px] text-ink2">{sub}</div>}
      {action && <div className="mt-5 w-full max-w-[280px]">{action}</div>}
    </div>
  );
}
export function Skeleton({ rows = 3, dark = false }: { rows?: number; dark?: boolean }) {
  return (
    <div className="flex flex-col gap-3">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className={dark ? "card-dark flex items-center gap-3 p-4" : "card flex items-center gap-3 p-4"}>
          <div className={dark ? "skeleton-dark h-10 w-10 rounded-full" : "skeleton h-10 w-10 rounded-full"} />
          <div className="flex-1">
            <div className={dark ? "skeleton-dark h-4 w-2/5 mb-2" : "skeleton h-4 w-2/5 mb-2"} />
            <div className={dark ? "skeleton-dark h-3 w-1/4" : "skeleton h-3 w-1/4"} />
          </div>
          <div className={dark ? "skeleton-dark h-5 w-16" : "skeleton h-5 w-16"} />
        </div>
      ))}
    </div>
  );
}
export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <span className="grid h-20 w-20 place-items-center rounded-full bg-dangersoft text-danger mb-4"><Icon name="warn" className="w-9 h-9" /></span>
      <div className="text-[17px] font-bold text-ink">{message}</div>
      {onRetry && <div className="mt-5 w-full max-w-[280px]"><Button variant="secondary" onClick={onRetry}>Try again</Button></div>}
    </div>
  );
}

// ── Spinner ──────────────────────────────────────────────────────────────────
export function Spinner({ className = 'w-5 h-5' }: { className?: string }) {
  return <span className={`${className} spin inline-block rounded-full border-2 border-brand/30 border-t-brand`} />;
}

// ── Sheet ──────────────────────────────────────────────────────────────────────
export function Sheet({ open, onClose, title, sub, children }: { open: boolean; onClose: () => void; title: string; sub?: string; children: React.ReactNode }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center fade-in" onMouseDown={onClose}>
      <div className="absolute inset-0 bg-ink/35 backdrop-blur-[2px]" />
      <div className="relative w-full max-w-[460px] rounded-t-[28px] bg-white px-5 pt-3 pb-[calc(22px+env(safe-area-inset-bottom))] sheet-up"
        onMouseDown={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-line" />
        <h3 className="text-[20px] font-bold text-ink">{title}</h3>
        {sub && <p className="mt-0.5 mb-4 text-[13px] text-ink2">{sub}</p>}
        {children}
      </div>
    </div>
  );
}

// ── TopBar ─────────────────────────────────────────────────────────────────────
export function TopBar({ title, right }: { title?: string; right?: React.ReactNode }) {
  return (
    <header className="flex items-center justify-between pt-[calc(6px+env(safe-area-inset-top))] pb-4">
      {title ? <h1 className="text-[22px] font-extrabold tracking-tight text-ink">{title}</h1> : <span />}
      {right}
    </header>
  );
}

// ── Bottom dock (3 tabs + centre Pay) ─────────────────────────────────────────
/** A floating dark pill. The app shell is light, so a dark dock grounds it and
 *  keeps the Pay action the brightest thing at the bottom of the screen. */
export function TabBar({ tab, setTab, lang, onPay }: { tab: string; setTab: (t: any) => void; lang: Lang; onPay: () => void }) {
  const t = (k: string) => (lang === 'ar' ? ({ home: 'الرئيسية', pay: 'ادفع', activity: 'النشاط' } as any)[k] : ({ home: 'Home', pay: 'Pay', activity: 'Activity' } as any)[k]);
  return (
    // No background mask: the dock is a floating pill, so it floats. A fade
    // mask painted a light band across the bottom of every screen.
    <nav className="fixed inset-x-0 bottom-0 z-30 mx-auto flex max-w-[460px] items-center justify-center px-4 pb-[calc(18px+env(safe-area-inset-bottom))] pt-3">
      <div className="home-dock">
        <DockBtn active={tab === 'card'} onClick={() => setTab('card')} icon="home" label={t('home')} />
        <button onClick={onPay} aria-label={t('pay')}
          className={`dock-fab grid place-items-center rounded-full grad-blue text-white shadow-[0_6px_16px_rgba(45,98,236,.45)] active:scale-95 transition ${tab === 'pay' ? 'ring-2 ring-white/80' : ''}`}>
          <Icon name="send" className="w-6 h-6" />
        </button>
        <DockBtn active={tab === 'activity'} onClick={() => setTab('activity')} icon="activity" label={t('activity')} />
      </div>
    </nav>
  );
}
/** A dock item. The active page carries a filled pill, so where you are is
 *  visible at a glance rather than inferred from a slightly brighter icon. */
function DockBtn({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: string; label: string }) {
  return (
    <button onClick={onClick} aria-current={active ? 'page' : undefined}
      className={`flex w-16 min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-bold transition ${active ? 'bg-white/15 text-white' : 'text-ondark3'}`}>
      <Icon name={icon} className="w-5 h-5" />
      <span>{label}</span>
    </button>
  );
}

// ── Slide to pay ─────────────────────────────────────────────────────────────────
export function SlideToPay({ onComplete, label, dir = 'ltr', disabled }: { onComplete: () => void; label: string; dir?: 'ltr' | 'rtl'; disabled?: boolean }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [px, setPx] = useState(0);
  const [done, setDone] = useState(false);
  const dragging = useRef(false);
  const T = 52, PAD = 5;
  const max = () => (trackRef.current ? trackRef.current.clientWidth - T - PAD * 2 : 0);
  useEffect(() => { setPx(0); setDone(false); }, [label]);
  const move = (e: React.PointerEvent) => {
    if (!dragging.current || !trackRef.current) return;
    const r = trackRef.current.getBoundingClientRect();
    let p = (e.clientX - r.left - PAD - T / 2) / max();
    if (dir === 'rtl') p = 1 - p;
    p = Math.max(0, Math.min(1, p));
    setPx(p * max());
    if (p >= 0.985) { dragging.current = false; setDone(true); onComplete(); }
  };
  return (
    <div ref={trackRef} dir={dir} style={{ touchAction: 'none' }} className="slide-pill"
      onPointerDown={(e) => { if (disabled || done) return; dragging.current = true; e.currentTarget.setPointerCapture(e.pointerId); move(e); }}
      onPointerMove={move} onPointerUp={() => { if (dragging.current) { dragging.current = false; if (!done) setPx(0); } }}
      onPointerCancel={() => { if (dragging.current) { dragging.current = false; setPx(0); } }}>
      <div className="slide-fill" style={{ width: px + T / 2, [dir === 'rtl' ? 'right' : 'left']: 0 } as any} />
      <div className="absolute inset-0 flex items-center justify-center px-16">
        <span className="truncate text-[15px] font-semibold text-ondark2">{done ? '✓' : label}</span>
      </div>
      <div className="absolute top-1 grid place-items-center rounded-full grad-blue text-white shadow"
        style={{ width: T, height: T, top: 4, [dir === 'rtl' ? 'right' : 'left']: PAD, transform: `translateX(${(dir === 'rtl' ? -1 : 1) * px}px)` } as any}>
        <Icon name="send" className="w-5 h-5" />
      </div>
    </div>
  );
}

// ── Biometric / Face verification modal ─────────────────────────────────────────
export function BiometricModal({ open, amountMinor, recipientName, onConfirm, onCancel, lang }: {
  open: boolean; amountMinor: number; recipientName: string; onConfirm: () => void; onCancel: () => void; lang: Lang;
}) {
  if (!open) return null;
  const ar = lang === 'ar';
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-6 fade-in">
      <div className="absolute inset-0 bg-ink/60 backdrop-blur-md" />
      <div className="relative w-full max-w-[360px] rounded-[28px] card-dark px-6 py-7 text-center sheet-up">
        <div className="relative mx-auto mb-5 grid h-28 w-28 place-items-center">
          <span className="absolute inset-0 rounded-full border-2 border-brand2/50 pulse-ring" />
          <span className="absolute inset-3 rounded-full bg-brand/20" />
          <span className="grid h-20 w-20 place-items-center rounded-full bg-brand/20 text-brand2"><Icon name="face" className="w-12 h-12" /></span>
        </div>
        <h3 className="text-[19px] font-bold text-white">{ar ? 'التحقق بالوجه' : 'Face verification'}</h3>
        <p className="mt-1 text-[13px] text-ondark3">{ar ? 'أكد هذه العملية بأمان' : 'Confirm this payment securely'}</p>
        <div className="my-4 rounded-2xl bg-darksurf p-4">
          <Money minor={amountMinor} className="block text-[26px] font-extrabold text-white" />
          <div className="mt-1 text-[13px] text-ondark3">{ar ? 'إلى' : 'to'} {recipientName}</div>
        </div>
        <button onClick={onConfirm} className="btn-grad">{ar ? 'تأكيد بالبصمة' : 'Confirm with biometrics'}</button>
        <button onClick={onCancel} className="mt-2 w-full rounded-full py-2.5 text-[14px] font-semibold text-ondark2">{ar ? 'إلغاء' : 'Cancel'}</button>
      </div>
    </div>
  );
}

// ── Toast ──────────────────────────────────────────────────────────────────────
export function Toast({ msg }: { msg: string | null }) {
  if (!msg) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[calc(14px+env(safe-area-inset-top))] z-[60] mx-auto w-fit max-w-[90%] rounded-full bg-ink px-4 py-2 text-[14px] font-semibold text-white shadow-lg fade-in">
      {msg}
    </div>
  );
}

// ── Offline banner ──────────────────────────────────────────────────────────────
export function OfflineBanner({ lang }: { lang: Lang }) {
  return (
    <div className="sticky top-0 z-20 bg-dangersoft text-danger text-[12px] font-semibold px-3 py-2 text-center">
      {lang === 'ar' ? 'أنت غير متصل — يتم عرض البيانات المحفوظة.' : 'You are offline — showing saved data.'}
    </div>
  );
}