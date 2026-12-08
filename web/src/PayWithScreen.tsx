import React, { useEffect, useState } from 'react';
import { Icon, Skeleton } from './ui';
import { api, fmtMinor, makeT } from './lib';
import { useApp } from './store';

type Source = 'miirra' | 'card' | 'bank';
type SourceInfo = { source: Source; label: string; available: boolean; reason?: string };

/**
 * Which rail funds this payment.
 *
 * The list comes from the WORKER (GET /api/wallets/sources), which decides
 * availability — so the UI can only ever offer what the transfer route will
 * accept. A source the server marks unavailable is shown with its reason
 * rather than hidden, so the user learns why instead of hitting a dead end.
 */
export function PayWithScreen() {
  const { lang, flow, go, setFlow } = useApp();
  const t = makeT(lang);
  const ar = lang === 'ar';
  const [sources, setSources] = useState<SourceInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [picked, setPicked] = useState<Source>('miirra');

  useEffect(() => {
    api.sources(true)
      .then((r) => setSources(r.sources || []))
      .catch(() => setSources([{ source: 'miirra', label: ar ? 'رصيد ميرا' : 'Miirra balance', available: true }]))
      .finally(() => setLoading(false));
  }, [ar]);

  const r = flow.recipient as any;
  const name = r?.name || '—';
  const chosen = sources.find((s) => s.source === picked);

  const proceed = () => {
    setFlow({ ...flow, paySource: picked } as any);
    go('review');
  };

  const iconFor = (s: Source) => (s === 'miirra' ? 'send' : s === 'card' ? 'card' : 'bank');

  return (
    <div className="-mx-4 flex min-h-dvh flex-col bg-dark px-5 pb-[calc(2.5rem+env(safe-area-inset-bottom))] pt-[calc(8px+env(safe-area-inset-top))] text-white sm:-mx-6">
      <div className="mb-3">
        <button onClick={() => go('keypad')} aria-label="Back"
          className="grid h-11 w-11 place-items-center rounded-full text-white/90 active:bg-white/12 transition">
          <Icon name="chevron" className="h-5 w-5 rotate-180" />
        </button>
      </div>

      <div className="text-center">
        <div className="text-[13px] text-ondark3">
          {ar ? 'الدفع إلى' : 'Sending to'} <span className="font-bold text-white">{name}</span>
        </div>
        <div className="money mt-1.5 text-[38px] font-extrabold leading-none tracking-tight text-white">
          {fmtMinor(flow.amountMinor)} <span className="align-top text-[19px] font-bold text-ondark3">LYD</span>
        </div>
      </div>

      <div className="mt-7">
        <div className="mb-2.5 px-1 text-[12px] font-bold text-ondark3">
          {ar ? 'طريقة الدفع' : 'Pay with'}
        </div>
        {loading ? (
          <Skeleton rows={2} dark />
        ) : (
          <div className="space-y-2.5">
            {sources.map((s) => {
              const on = picked === s.source;
              const cls = [
                'flex w-full items-center gap-3 rounded-2xl border p-4 text-start transition',
                on ? 'border-brand2 bg-white/10' : 'border-darkline bg-darkcard',
                s.available ? 'active:scale-[.99]' : 'opacity-45',
              ].join(' ');
              return (
                <button key={s.source} disabled={!s.available} onClick={() => setPicked(s.source)} className={cls}>
                  <span className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-xl bg-white/10 text-brand2">
                    <Icon name={iconFor(s.source)} className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14.5px] font-bold text-white">{s.label}</span>
                    {s.reason && <span className="mt-0.5 block text-[11.5px] text-ondark3">{s.reason}</span>}
                  </span>
                  <span className="grid h-5 w-5 flex-shrink-0 place-items-center rounded-full border-2"
                    style={{ borderColor: on ? '#4B83F2' : '#272932', background: on ? '#4B83F2' : 'transparent', color: '#fff' }}>
                    {on && <Icon name="check" className="h-3 w-3" />}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="mt-auto pt-8">
        <button onClick={proceed} disabled={!chosen?.available} className="btn-grad disabled">
          {ar ? 'متابعة' : 'Continue'}
        </button>
      </div>
    </div>
  );
}