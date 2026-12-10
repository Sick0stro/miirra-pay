import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  api, isAuthed, setAuth, toMinor, FACE_VERIFY_LYD, PIN_STEP_UP_LYD, newIdem,
  type Balance, type Activity, type Rail, type Contact, type Lang,
} from './lib';

export type Tab = 'card' | 'pay' | 'activity';
export type Route =
  | 'home' | 'topup' | 'scanIban' | 'manageCard' | 'keypad'
  | 'scanQr' | 'recipient' | 'review' | 'biometric' | 'confirm'
  | 'receipt' | 'checkout' | 'withdraw' | 'request' | 'verify' | 'account' | 'activity' | 'pin' | 'payWith';

/** Where the user is, so a refresh returns them there. */
const TAB_KEY = 'mp_tab';
const ROUTE_KEY = 'mp_route';
/**
 * Routes a refresh may restore. Two groups are deliberately absent:
 *
 *  - The money-flow screens (review / pin / biometric / confirm / receipt /
 *    payWith / checkout): their state lives in the Flow object, which is not
 *    persisted, so restoring one would show a half-built payment with no
 *    recipient. They always start fresh.
 *  - The camera screens (scanQr / scanIban): restoring them on load would
 *    prompt for the camera before the user has asked for anything, and the
 *    scan result is lost anyway. They start on the safe screen.
 *
 * Everything else (Home and its tab, top-up, withdraw, recipient, request,
 * verification, account) is safe to return to.
 */
const RESTORABLE_ROUTES = new Set<string>([
  'home', 'topup', 'manageCard', 'recipient',
  'withdraw', 'request', 'verify', 'account', 'activity',
]);

export type FlowStep = 'idle' | 'review' | 'pin' | 'biometric' | 'settling' | 'done';
export interface Flow {
  step: FlowStep;
  amountMinor: number;
  recipient: Contact | { userId?: string; raw?: string; name: string; imageUrl?: string | null };
  note: string;
  source: 'keypad' | 'qr' | 'checkout' | 'withdraw' | 'request';
  /** Idempotency key minted when the flow starts, so the step-up token the PIN
   *  screen mints is bound to the same key the transfer will use. */
  idempotencyKey?: string;
  /** When this payment settled (ms), so a receipt can print the exact time. */
  createdAt?: number;
  /** One-payment step-up proof from the PIN screen (server-validated). */
  stepUpToken?: string;
  /** Which rail funds this payment (the Pay-with selector). */
  paySource?: 'miirra' | 'card' | 'bank';
  txId?: string;
  error?: string;
}

// Demo contacts (the seeded test accounts). A real build would fetch these.
export const CONTACTS: Contact[] = [
  { userId: 'test-alice', name: 'Alice', handle: '@alice' },
  { userId: 'test-bob', name: 'Bob', handle: '@bob' },
  { userId: 'test-carol', name: 'Carol', handle: '@carol' },
  { userId: 'test-dina', name: 'Dina', handle: '@dina' },
];

interface AppState {
  lang: Lang;
  setLang: (l: Lang) => void;
  authed: boolean;
  signIn: (token: string, devUser: string) => Promise<void>;
  signOut: () => void;

  balance: Balance | null;
  activity: Activity[];
  rails: Rail[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;

  tab: Tab;
  setTab: (t: Tab) => void;
  route: Route;
  go: (r: Route) => void;
  back: () => void;

  cardTier: 'standard' | 'plus' | 'max';
  setCardTier: (t: 'standard' | 'plus' | 'max') => void;
  frozen: boolean;
  setFrozen: (b: boolean) => void;

  // Registered bank account (bound on first bank top-up; withdrawals must match).
  linkedIban: string | null;
  setLinkedIban: (iban: string | null) => void;

  flow: Flow;
  setFlow: (f: Flow) => void;
  initiatePayment: (p: { amountMinor: number; recipient: Flow['recipient']; note?: string; source: Flow['source'] }) => void;
  completeSwipe: () => void;
  confirmBiometric: () => void;
  /** Called by the PIN screen with the step-up token it minted. */
  confirmPin: (stepUpToken: string) => void;
  cancelFlow: () => void;
  lastReceipt: Flow | null;
  /** Open the receipt for a settled movement. Accepts `null` so callers can hand
   *  over the last receipt without guarding it first. */
  openReceipt: (f: Flow | null) => void;

  toast: string | null;
  showToast: (msg: string) => void;

  // A pending amount carried from the keypad/QR into the recipient picker.
  draftAmountMinor: number;
  setDraftAmountMinor: (n: number) => void;

  /** Recipient captured from a scanned Miirra QR (real handoff between users). */
  scannedRecipient: { userId: string; name: string; imageUrl?: string | null } | null;
  /** Which mode the QR screen opens in: 'scan' (camera) or 'my' (my own code). */
  qrIntent: 'scan' | 'my';
  /** Open the QR screen in a specific mode — the home header asks for 'my'. */
  openQr: (mode: 'scan' | 'my') => void;
  setScannedRecipient: (r: { userId: string; name: string } | null) => void;

  userName: string;
  /** Clerk profile photo, when the user has one (avatar shows the real face). */
  userImageUrl: string | null;
  userPhone: string | null;
  userUsername: string | null;
  userHasPassword: boolean;
  userHasTwoFactor: boolean;

  /** Push a Clerk profile into the store (Clerk is the source of truth for identity). */
  setIdentity: (id: { name: string; username?: string | null; imageUrl?: string | null; phone?: string | null }) => void;
  userId: string;
  demo: boolean;
}

const Ctx = createContext<AppState | null>(null);

const EMPTY_FLOW: Flow = { step: 'idle', amountMinor: 0, recipient: { name: '' }, note: '', source: 'keypad' };

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>((localStorage.getItem('mp_lang') as Lang) || 'en');
  // A stored token restores the session on reload in BOTH modes. `mp_clerk`
  // records that this build has Clerk configured; it used to gate `authed`,
  // which made every production reload show the sign-in screen even with a
  // valid token. Clerk mode now handles its own sign-in (the ClerkGate mints a
  // fresh token once Clerk reports isSignedIn) and only uses the flag to decide
  // whether a 401 is a real sign-out or a short-lived token refresh.
  const [authed, setAuthed] = useState(() => isAuthed());
  const [balance, setBalance] = useState<Balance | null>(null);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [rails, setRails] = useState<Rail[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Where the user is, restored from storage so a refresh returns them to the
  // same place. A FRESH entry (nothing stored, or a value we don't recognise)
  // lands on Home — the app used to open on the Pay keypad, which is the wrong
  // first impression for a wallet.
  const [tab, setTab] = useState<Tab>(() => {
    const v = localStorage.getItem(TAB_KEY);
    return v === 'card' || v === 'pay' || v === 'activity' ? v : 'card';
  });
  const [route, setRoute] = useState<Route>(() => {
    const v = localStorage.getItem(ROUTE_KEY);
    return v && RESTORABLE_ROUTES.has(v) ? (v as Route) : 'home';
  });
  const [cardTier, setCardTier] = useState<'standard' | 'plus' | 'max'>('standard');
  const [frozen, setFrozen] = useState(false);
  const [linkedIban, setLinkedIbanState] = useState<string | null>(localStorage.getItem('mp_linked_iban'));
  const [flow, setFlow] = useState<Flow>(EMPTY_FLOW);
  const [lastReceipt, setLastReceipt] = useState<Flow | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [draftAmountMinor, setDraftAmountMinor] = useState(0);
  const [scannedRecipient, setScannedRecipient] = useState<{ userId: string; name: string; imageUrl?: string | null } | null>(null);
  const [qrIntent, setQrIntent] = useState<'scan' | 'my'>('scan');
  // Empty until a real profile resolves; the UI shows a skeleton instead of a
  // placeholder name so a generic 'Miirra user' can never be mistaken for real.
  const [userName, setUserName] = useState('');
  const [userImageUrl, setUserImageUrl] = useState<string | null>(null);
  const [userPhone, setUserPhone] = useState<string | null>(null);
  const [userUsername, setUserUsername] = useState<string | null>(null);
  const [userHasPassword, setUserHasPassword] = useState(false);
  const [userHasTwoFactor, setUserHasTwoFactor] = useState(false);
  const [userId, setUserId] = useState('');
  const [demo, setDemo] = useState(false);
  const toastTimer = useRef<number | undefined>(undefined);

  const setLang = (l: Lang) => { setLangState(l); localStorage.setItem('mp_lang', l); };
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2200);
  }, []);

  const refresh = useCallback(async () => {
    if (!isAuthed()) return;
    setLoading(true);
    try {
      const [b, a] = await Promise.all([api.balance(), api.activity(50)]);
      setBalance(b);
      setActivity(a.activity || []);
      setError(null);
    } catch (e: any) {
      setError(e?.status >= 500 || !e?.status ? 'Could not load your wallet.' : (e.message || 'Could not load your wallet.'));
      // In Clerk mode a 401 just means the short-lived token expired; the Clerk
      // gate re-mints a fresh one, so don't drop the session here (that caused
      // the refresh flash/leak). In token/dev mode a 401 is a real sign-out.
      if (localStorage.getItem('mp_clerk') !== '1' && e?.status === 401) setAuthed(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { api.rails().then((r) => setRails(r.rails || [])).catch(() => {}); }, []);
  useEffect(() => { api.health().then((h) => setDemo(!!h.demo)).catch(() => {}); }, []);
  useEffect(() => { if (authed) refresh(); }, [authed, refresh]);

  const signIn = async (token: string, devUser: string) => {
    setAuth(token, devUser);
    const me = await api.me(); // throws on bad creds
    // Prefer what we already hold (a Clerk profile pushed by useSessionKeeper)
    // over the backend's view; fill in only what is still missing.
    setUserName(me.name || me.email || '');
    setUserImageUrl(me.imageUrl ?? null);
    setUserPhone(me.phone ?? null);
    setUserUsername(me.username ?? null);
    setUserHasPassword(!!me.hasPassword);
    setUserHasTwoFactor(!!me.hasTwoFactor);
    setUserId(me.id);
    setAuthed(true);
  };
  // A restored session (a stored token or dev user) skips signIn(), so the
  // identity is never fetched — including the user id "My QR" has to encode.
  // Hydrate it once from the server. Clerk's own profile sync (useSessionKeeper)
  // fills the display fields later; this guarantees the id is present.
  useEffect(() => {
    if (!authed || userId) return;
    let cancelled = false;
    (async () => {
      try {
        const me = await api.me();
        if (cancelled) return;
        setUserName(me.name || me.email || '');
        setUserImageUrl(me.imageUrl ?? null);
        setUserPhone(me.phone ?? null);
        setUserUsername(me.username ?? null);
        setUserHasPassword(!!me.hasPassword);
        setUserHasTwoFactor(!!me.hasTwoFactor);
        if (me.id) setUserId(me.id);
      } catch { /* a bad session surfaces through refresh(); the gate handles it */ }
    })();
    return () => { cancelled = true; };
  }, [authed, userId]);

  // routeRef mirrors `route` so the navigation helpers below never close over a
  // stale value (they are called from event handlers deep in a screen).
  const routeRef = useRef<Route>(route);
  useEffect(() => { routeRef.current = route; }, [route]);
  // Browser history is the single source of truth for "back": every forward
  // navigation pushes an entry, and popstate (the browser's back, or ours)
  // reads it. One mechanism means the in-app "<" and the browser's back button
  // can never disagree.
  useEffect(() => {
    if (!window.history.state || (window.history.state as any).mpRoute === undefined) {
      window.history.replaceState({ mpRoute: routeRef.current }, '');
    }
    const onPop = (e: PopStateEvent) => {
      const r = (e.state as { mpRoute?: Route } | null)?.mpRoute;
      const next = r && RESTORABLE_ROUTES.has(r) ? r : 'home';
      if (next === 'keypad') { setTab('pay'); routeRef.current = 'home'; setRoute('home'); return; }
      routeRef.current = next;
      setRoute(next);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  // Persist the position on every change (cheap, and a refresh then feels like
  // nothing happened).
  useEffect(() => {
    try { localStorage.setItem(TAB_KEY, tab); localStorage.setItem(ROUTE_KEY, route); } catch { /* private mode */ }
  }, [tab, route]);

  const setIdentity = useCallback((id: { name: string; username?: string | null; imageUrl?: string | null; phone?: string | null }) => {
    if (id.name && id.name !== 'Miirra user') { setUserName(id.name); }
    if (id.username !== undefined) setUserUsername(id.username ?? null);
    if (id.imageUrl !== undefined) setUserImageUrl(id.imageUrl ?? null);
    if (id.phone !== undefined) setUserPhone(id.phone ?? null);
  }, []);

  const signOut = async () => {
    // Clear the Clerk session too (so a different account can sign in), then
    // drop local auth state.
    try { await (window as any).Clerk?.signOut(); } catch { /* ignore */ }
    setAuth('', '');
    setAuthed(false);
    setBalance(null);
    setActivity([]);
    setUserId('');
  };

  // 'keypad' is the Pay TAB, not a screen of its own. Routing to it must land
  // on the keypad with the dock showing and the Pay tab selected — the same as
  // tapping Pay in the dock. It used to be a bare setRoute, and since App.tsx
  // has no 'keypad' case it silently rendered CardHome instead, which is how a
  // QR scan (or picking a recipient) looked like it worked and never paid.
  const go = (r: Route) => {
    if (r === 'keypad') { setTab('pay'); routeRef.current = 'home'; setRoute('home'); return; }
    if (r === routeRef.current) return;
    routeRef.current = r;
    setRoute(r);
    // Remember this screen so Back has somewhere to go.
    try { window.history.pushState({ mpRoute: r }, ''); } catch { /* no history */ }
  };
  /** Back means the previous screen — not "jump home". */
  const back = () => {
    if (window.history.length > 1) { window.history.back(); return; }
    setTab('card');
    routeRef.current = 'home';
    setRoute('home');
  };

  const setLinkedIban = (iban: string | null) => {
    setLinkedIbanState(iban);
    if (iban) localStorage.setItem('mp_linked_iban', iban);
    else localStorage.removeItem('mp_linked_iban');
  };

  // ── The ONE payment state machine every path runs through ──────────────────
  const initiatePayment: AppState['initiatePayment'] = useCallback((p) => {
    setFlow({
      step: 'review',
      amountMinor: p.amountMinor,
      recipient: p.recipient,
      note: p.note || '',
      source: p.source,
      // Minted up front so the PIN screen can bind its step-up token to the
      // exact key this flow will transfer with.
      idempotencyKey: newIdem('pay'),
    });
    setRoute('review');
  }, []);

  const settle = useCallback(async (f: Flow) => {
    setFlow({ ...f, step: 'settling' });
    try {
      let txId: string;
      if (f.source === 'withdraw') {
        const r = await api.withdraw({
          idempotencyKey: newIdem('wd'),
          amountMinor: f.amountMinor,
          debtorAccount: { schemeName: 'iban', identification: (f.recipient as any).raw || '', name: 'Wallet' },
          creditorInstitution: { name: 'Bank', code: '000' },
          description: f.note || 'Wallet withdrawal',
        });
        txId = r.id;
      } else {
        const r = await api.transfer({
          idempotencyKey: f.idempotencyKey || newIdem('pay'),
          receiver: 'userId' in f.recipient && (f.recipient as any).userId
            ? {
                userId: (f.recipient as any).userId,
                ...((f.recipient as any).name ? { name: (f.recipient as any).name } : {}),
                ...((f.recipient as any).imageUrl ? { imageUrl: (f.recipient as any).imageUrl } : {}),
              }
            : { raw: (f.recipient as any).raw },
          amountMinor: f.amountMinor,
          note: f.note || undefined,
          ...(f.stepUpToken ? { stepUpToken: f.stepUpToken } : {}),
        });
        txId = r.id;
      }
      const settledAt = Date.now();
      setFlow({ ...f, step: 'done', txId, createdAt: settledAt });
      setLastReceipt({ ...f, step: 'done', txId, createdAt: settledAt });
      setRoute('confirm');
      // The draft has done its job (it carried the amount across the keypad ->
      // recipient -> keypad hops); clear it so the next send starts empty.
      setDraftAmountMinor(0);
      refresh();
    } catch (e: any) {
      setFlow({ ...f, step: 'review', error: e?.message || 'Payment failed' });
      showToast(e?.message || 'Payment failed');
    }
  }, [refresh, showToast, setDraftAmountMinor]);

  /**
   * Slide-to-confirm. Above the PIN threshold the flow stops at the PIN screen
   * (or the biometric screen above the face threshold, which is the stronger
   * factor and stands in for a PIN). The PIN screen calls `confirmPin`.
   */
  const completeSwipe = useCallback(() => {
    setFlow((f) => {
      if (f.amountMinor > FACE_VERIFY_LYD * 100) {
        setRoute('biometric');
        return { ...f, step: 'biometric' };
      }
      if (f.amountMinor >= PIN_STEP_UP_LYD * 100) {
        setRoute('pin');
        return { ...f, step: 'pin' };
      }
      void settle(f);
      return f;
    });
  }, [settle]);

  const confirmBiometric = useCallback(() => { setFlow((f) => { void settle(f); return f; }); }, [settle]);

  /**
   * The PIN screen's success path: the step-up token it minted rides with the
   * transfer, so the server can confirm the proof is for THIS payment.
   */
  const confirmPin = useCallback((stepUpToken: string) => {
    setFlow((f) => {
      if (stepUpToken) (f as Flow & { stepUpToken?: string }).stepUpToken = stepUpToken;
      void settle({ ...f, stepUpToken } as Flow & { stepUpToken?: string });
      return f;
    });
  }, [settle]);

  const cancelFlow = useCallback(() => { setFlow(EMPTY_FLOW); setRoute('home'); }, []);
  const openQr = useCallback((mode: 'scan' | 'my') => {
    setQrIntent(mode);
    routeRef.current = 'scanQr';
    setRoute('scanQr');
    try { window.history.pushState({ mpRoute: 'scanQr' }, ''); } catch { /* no history */ }
  }, []);
  const openReceipt = useCallback((f: Flow | null) => { if (f) setLastReceipt(f); setRoute('receipt'); }, []);

  const value = useMemo<AppState>(() => ({
    lang, setLang, authed, signIn, signOut, setIdentity,
    balance, activity, rails, loading, error, refresh,
    tab, setTab, route, go, back,
    cardTier, setCardTier, frozen, setFrozen,
    linkedIban, setLinkedIban,
    flow, setFlow, initiatePayment, completeSwipe, confirmBiometric, confirmPin, cancelFlow, openQr, lastReceipt, openReceipt,
    toast, showToast,
    draftAmountMinor, setDraftAmountMinor,
    userName, userImageUrl, userPhone, userUsername, userHasPassword, userHasTwoFactor, userId, demo,
      scannedRecipient, setScannedRecipient,
    qrIntent,
  }), [lang, authed, balance, activity, rails, loading, error, tab, route, cardTier, frozen, linkedIban, flow, setFlow, lastReceipt, toast, draftAmountMinor, userName, userImageUrl, userPhone, userUsername, userHasPassword, userHasTwoFactor, userId, demo, setIdentity, scannedRecipient]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const c = useContext(Ctx);
  if (!c) throw new Error('useApp outside provider');
  return c;
}