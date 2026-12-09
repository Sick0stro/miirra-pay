// Wallet transfer repro/fix test — the bug: "I sent money via QR, it looked
// like it worked, but neither side shows the transaction."
//
// Drives the real API exactly the app does (dev gate, then a wallet-to-wallet
// transfer) and asserts BOTH sides' balances and activity reflect it.
//
// Script standards: retry with backoff (429/5xx/network), incremental save of
// every step, --resume to skip steps already recorded in the output dir.
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.PAY_URL ?? 'http://127.0.0.1:8791';
const SENDER = process.env.E2E_SENDER ?? 'e2e-user';
const RECEIVER = process.env.E2E_RECEIVER ?? 'test-bob';
const AMOUNT_MINOR = Number(process.env.E2E_AMOUNT_MINOR ?? 500); // 5.00 LYD
const OUT_DIR = process.env.E2E_OUT_DIR ?? path.join(process.env.TEMP ?? '.', 'opencode', 'wallet-transfer-repro');
const RESUME = process.argv.includes('--resume');
const STATE_FILE = path.join(OUT_DIR, 'state.json');

fs.mkdirSync(OUT_DIR, { recursive: true });
const state = RESUME && fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : { steps: {}, log: [] };
const save = () => fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 1));

/** fetch with exponential backoff on 429 / 5xx / network errors. */
async function api(method, p, body, devUser, attempt = 0) {
  const h = { accept: 'application/json' };
  if (body) h['content-type'] = 'application/json';
  if (devUser) h['x-dev-user'] = devUser;
  try {
    const r = await fetch(BASE + p, {
      method,
      headers: h,
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await r.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* keep null */ }
    if (r.status === 429 || r.status >= 500) throw new Error(`HTTP ${r.status}: ${text.slice(0, 120)}`);
    state.log.push({ at: new Date().toISOString(), method, p, status: r.status, body: json });
    save();
    return { status: r.status, json, text };
  } catch (e) {
    if (attempt >= 5) throw e;
    const wait = Math.min(8000, 500 * 2 ** attempt);
    state.log.push({ at: new Date().toISOString(), method, p, retry: attempt + 1, wait, err: String(e.message).slice(0, 120) });
    save();
    await new Promise((res) => setTimeout(res, wait));
    return api(method, p, body, devUser, attempt + 1);
  }
}

const step = (name) => {
  if (state.steps[name]) { console.log(`  -- ${name}: already done (resume)`); return false; }
  state.steps[name] = { at: new Date().toISOString() };
  save();
  return true;
};
const done = (name, extra) => { state.steps[name] = { ...state.steps[name], ok: true, ...extra }; save(); };

let pass = 0, fail = 0;
const ok = (n, c, d) => { c ? (pass++, console.log('  PASS', n)) : (fail++, console.log('  FAIL', n, d !== undefined ? JSON.stringify(d).slice(0, 400) : '')); };

console.log(`\n== wallet transfer repro: ${SENDER} -> ${RECEIVER}, ${AMOUNT_MINOR / 100} LYD ==`);

// ── 0. both accounts exist and are funded ────────────────────────────────────
if (step('fund')) {
  for (const u of [SENDER, RECEIVER]) {
    const r = await api('POST', '/api/dev/faucet', { userId: u, amountMinor: 100000 }, u);
    ok(`faucet funds ${u}`, r.status === 200 || r.status === 201, { status: r.status, body: r.json });
  }
  done('fund');
}

// ── 1. BEFORE ────────────────────────────────────────────────────────────────
let before = { sender: null, receiver: null };
if (step('before')) {
  before.sender = (await api('GET', '/api/wallets/balance', null, SENDER)).json;
  before.receiver = (await api('GET', '/api/wallets/balance', null, RECEIVER)).json;
  done('before', { before });
  console.log('  sender balance  :', JSON.stringify(before.sender));
  console.log('  receiver balance:', JSON.stringify(before.receiver));
}

// ── 2. THE TRANSFER (exactly what the app sends for a QR/keypad payment) ─────
let transfer = null;
if (step('transfer')) {
  transfer = await api('POST', '/api/wallets/transfer', {
    idempotencyKey: `repro-${Date.now().toString(36)}`,
    receiver: { userId: RECEIVER },
    amountMinor: AMOUNT_MINOR,
    note: 'qr repro',
    tier: 'EDD',
    diditSessionId: 'dev-biometric-approved',
  }, SENDER);
  state.transfer = { status: transfer.status, json: transfer.json };
  save();
  console.log('  transfer response:', transfer.status, JSON.stringify(transfer.json));
} else {
  // --resume: the recorded response stands in, so the assertion still runs.
  transfer = state.transfer ?? { status: 0, json: null };
  console.log('  transfer (from state):', transfer.status, JSON.stringify(transfer.json));
}
ok('the transfer API accepted the payment', transfer.status === 200 || transfer.status === 201, { status: transfer?.status, body: transfer?.json });

// ── 3. AFTER: both balances and both activity feeds ──────────────────────────
let after = null;
if (step('after')) {
  const bs = (await api('GET', '/api/wallets/balance', null, SENDER)).json;
  const br = (await api('GET', '/api/wallets/balance', null, RECEIVER)).json;
  const as = (await api('GET', '/api/wallets/activity?limit=20', null, SENDER)).json;
  const ar = (await api('GET', '/api/wallets/activity?limit=20', null, RECEIVER)).json;
  after = { senderBal: bs, receiverBal: br, senderAct: as, receiverAct: ar };
  done('after', { after });
}

const findTx = (list, amountMinor) => (list?.activity ?? list?.transactions ?? list?.items ?? [])
  .find((t) => Number(t.amountMinor ?? t.amount_minor ?? t.principal_minor ?? t.principal ?? 0) === amountMinor);

console.log('\n== did the money actually move? ==');
const sBefore = Number(before.sender?.availableMinor ?? before.sender?.available ?? 0);
const rBefore = Number(before.receiver?.availableMinor ?? before.receiver?.available ?? 0);
const sAfter = Number(after.senderBal?.availableMinor ?? after.senderBal?.available ?? 0);
const rAfter = Number(after.receiverBal?.availableMinor ?? after.receiverBal?.available ?? 0);
console.log(`  sender   available: ${sBefore / 100} -> ${sAfter / 100} LYD`);
console.log(`  receiver available: ${rBefore / 100} -> ${rAfter / 100} LYD`);

ok("sender's balance went DOWN by the amount", sBefore - sAfter === AMOUNT_MINOR,
  { sBefore, sAfter, expectedDelta: AMOUNT_MINOR, actualDelta: sBefore - sAfter });
ok("receiver's balance went UP by the amount", rAfter - rBefore === AMOUNT_MINOR,
  { rBefore, rAfter, expectedDelta: AMOUNT_MINOR, actualDelta: rAfter - rBefore });

const sRow = findTx(after.senderAct, AMOUNT_MINOR);
const rRow = findTx(after.receiverAct, AMOUNT_MINOR);
ok('the sender sees the debit in their activity feed', !!sRow, { feed: after.senderAct });
ok('the receiver sees the credit in their activity feed', !!rRow, { feed: after.receiverAct });

console.log('\nRESULT: ' + pass + ' passed, ' + fail + ' failed');
fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify({ pass, fail, transfer, before, after }, null, 1));
process.exit(fail ? 1 : 0);