import React from 'react';
import type { Lang } from './lib';

export type CardTier = 'standard' | 'plus' | 'max';

/**
 * Premium "transparent-gradient" credit card (Untitled-UI-style), Miirra purple.
 * VISUAL ONLY — it does not issue, validate or process a card. The number is
 * masked and no card-network logo is shown (no card programme exists yet).
 */
export function CreditCard({ holder, tier, frozen, lang }: { holder: string; tier: CardTier; frozen: boolean; lang: Lang }) {
  const ar = lang === 'ar';
  const tierLabel = tier === 'plus' ? (ar ? 'ميرا بلس' : 'MIIRRA+') : tier === 'max' ? (ar ? 'ميرا ماكس' : 'MIIRRA MAX') : (ar ? 'الأساسية' : 'STANDARD');
  return (
    <div className="relative mx-auto w-full max-w-[428px] select-none" style={{ aspectRatio: '85.6 / 53.98', perspective: 1200 }}>
      <div className="relative h-full w-full overflow-hidden rounded-[22px] text-white shadow-2xl"
        style={{
          background: 'linear-gradient(135deg,#6d5efc 0%,#4f46e5 45%,#7c3aed 100%)',
          filter: frozen ? 'grayscale(0.7) brightness(0.85)' : undefined,
          border: '1px solid rgba(255,255,255,.35)',
        }}>
        {/* glossy arcs */}
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute" style={{ width: '120%', height: '160%', top: '-30%', left: '-20%', borderRadius: 999, background: 'radial-gradient(circle at 30% 30%, rgba(255,255,255,.28), rgba(255,255,255,0) 60%)' }} />
          <div className="absolute" style={{ width: '80%', height: '130%', top: '-10%', right: '-15%', borderRadius: 999, background: 'linear-gradient(160deg, rgba(167,139,250,.9), rgba(109,94,252,0) 70%)' }} />
          <div className="absolute inset-0" style={{ background: 'linear-gradient(118deg, rgba(255,255,255,.22), rgba(255,255,255,.03) 45%, rgba(255,255,255,0) 60%)' }} />
        </div>

        <div className="relative z-[2] flex h-full flex-col justify-between p-5">
          <div className="flex items-center justify-between">
            <span className="rounded-full border border-white/40 bg-black/20 px-2.5 py-1 text-[11px] font-bold tracking-wide backdrop-blur">
              {frozen ? (ar ? 'مجمدة' : 'FROZEN') : tierLabel}
            </span>
            <Contactless />
          </div>

          <div className="flex items-center justify-between">
            <div className="h-8 w-11 rounded-md border border-white/50" style={{ background: 'linear-gradient(135deg,#f3e7c3,#c8a96e 50%,#e8d5a7)' }} />
            <span className="rounded-full bg-black/25 px-2 py-1 text-[10px] font-semibold backdrop-blur">{ar ? 'اضغط للقلب' : 'Tap to flip'}</span>
          </div>

          <div>
            <div className="font-mono text-[15px] font-bold tracking-[0.2em]" dir="ltr">•••• •••• •••• 1234</div>
            <div className="mt-2 flex items-end justify-between">
              <div className="min-w-0">
                <div className="truncate text-[11px] font-bold tracking-wider">{holder}</div>
                <div className="text-[10px] opacity-85">{ar ? 'صالحة حتى' : 'VALID THRU'} · 12/29</div>
              </div>
              <div className="flex items-center gap-1.5 text-sm font-extrabold tracking-wide" dir="ltr">
                <Starburst /> <span>MIIRRA PAY</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Contactless() {
  return <svg className="h-[22px] w-[22px] opacity-90" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M6.5 15.5a6.5 6.5 0 0 1 0-7" /><path d="M10.5 18a11 11 0 0 1 0-12" /><path d="M14.5 20.5a15.5 15.5 0 0 1 0-17" /></svg>;
}
function Starburst() {
  return <svg className="h-[18px] w-[18px]" viewBox="0 0 32 32" fill="currentColor"><rect x="14.5" y="2" width="3" height="28" rx="1.5" /><rect x="2" y="14.5" width="28" height="3" rx="1.5" /><rect x="14.5" y="2" width="3" height="28" rx="1.5" transform="rotate(45 16 16)" /><rect x="14.5" y="2" width="3" height="28" rx="1.5" transform="rotate(-45 16 16)" /></svg>;
}