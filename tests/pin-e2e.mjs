// PIN step-up auth E2E: enrol, verify, wrong-PIN lockout, token binding.
// Uses the same sandbox-cohort user the CBL evals use, so the money-path
// assertions bypass the CBL perimeter gate (which has its own eval layer).
const API = process.env.MIIRRA_PAY_URL ?? 'http://127.0.0.1:8791';
const USER = process.env.E2E_USER ?? 'e2e-user';

let pass = 0, fail = 0;
const ok = (n, c, d) => { c ? (pass++, console.log('  PASS', n)) : (fail++, console.log('  FAIL', n, d || '')) };
const call = async (m, p, b) => {
  const r = await fetch(API + p, {
    method: m,
    headers: { 'content-type': 'application/json', 'x-dev-user': USER },
    body: b ? JSON.stringify(b) : undefined,
  });
  const t = await r.text();
  let d = null; try { d = t ? JSON.parse(t) : null } catch { d = t }
  return { status: r.status, data: d };
};

console.log(`\nPIN step-up E2E — user ${USER}\n`);

// The suite is re-runnable against the same user, and a previous run leaves it
// LOCKED by design — which also blocks re-enrolment. The dev-only reset endpoint
// clears it so each run starts clean (and cannot exist in production).
await call('POST', '/api/wallets/pin/reset', {});
let r = await call('GET', '/api/wallets/pin');
ok('no PIN after reset', r.data.set === false, JSON.stringify(r.data));
r = await call('POST', '/api/wallets/pin', { pin: '12345' });
ok('set a PIN', r.status === 201, JSON.stringify(r.data));
r = await call('GET', '/api/wallets/pin');
ok('PIN is set and unlocked', r.data.set === true && r.data.locked === false, JSON.stringify(r.data));
r = await call('POST', '/api/wallets/pin', { pin: '99999' });
ok('changing a PIN requires the current one', r.status === 400 && r.data.error.code === 'current_pin_required', JSON.stringify(r.data));
r = await call('POST', '/api/wallets/pin', { pin: '54321', currentPin: '12345' });
ok('the current PIN lets it change', r.status === 201, JSON.stringify(r.data));
r = await call('POST', '/api/wallets/pin', { pin: '12345', currentPin: '54321' });
ok('change it back for the rest of the run', r.status === 201, JSON.stringify(r.data));

console.log('\n2. verification');
const IDEM = 'pin-' + Math.random().toString(36).slice(2, 10);
const payment = { amountMinor: 15000, receiverUserId: 'pin-recv', idempotencyKey: IDEM };
r = await call('POST', '/api/wallets/pin/verify', { pin: '11111', ...payment });
ok('a wrong PIN is rejected', r.status === 401 && r.data.error.code === 'pin_incorrect', JSON.stringify(r.data).slice(0, 120));
r = await call('POST', '/api/wallets/pin/verify', { pin: '12345', ...payment });
ok('the right PIN returns a token', r.status === 200 && typeof r.data.stepUpToken === 'string', JSON.stringify(r.data).slice(0, 120));
const token = r.data.stepUpToken;

console.log('\n3. token is bound to one payment');
r = await call('POST', '/api/wallets/pin/verify', { pin: '12345', ...payment });
const t2 = r.data.stepUpToken;
// Rebound to a different amount
r = await call('POST', '/api/wallets/pin/verify', { pin: '12345', amountMinor: 15001, receiverUserId: 'pin-recv', idempotencyKey: IDEM });
ok('a different amount mints a different token', r.data.stepUpToken !== token);

// A transfer with the wrong token must be refused by the step-up gate.
r = await call('POST', '/api/wallets/transfer', {
  idempotencyKey: IDEM, receiver: { userId: 'pin-recv' }, amountMinor: 15001, stepUpToken: token, tier: 'EDD',
});
ok('token bound to another amount is refused', r.status === 403, JSON.stringify(r.data).slice(0, 160));

console.log('\n4. the gate itself');
// A qualifying payment with no proof at all.
r = await call('POST', '/api/wallets/transfer', {
  idempotencyKey: 'nogate-' + Math.random().toString(36).slice(2, 8),
  receiver: { userId: 'pin-recv' }, amountMinor: 15000, tier: 'EDD',
});
ok('a >=100 LYD payment without a token is refused', r.status === 401, JSON.stringify(r.data).slice(0, 160));
// Below the threshold, no proof needed.
r = await call('POST', '/api/wallets/transfer', {
  idempotencyKey: 'below-' + Math.random().toString(36).slice(2, 8),
  receiver: { userId: 'pin-recv' }, amountMinor: 5000, tier: 'EDD',
});
ok('a <100 LYD payment needs no proof', r.status === 201, JSON.stringify(r.data).slice(0, 160));
// With the right token. The key is minted once and used for BOTH the verify
// and the transfer, because the token is bound to that key.
const OK_KEY = 'ok-' + Math.random().toString(36).slice(2, 8);
const okToken = (await call('POST', '/api/wallets/pin/verify',
  { pin: '12345', amountMinor: 15000, receiverUserId: 'pin-recv', idempotencyKey: OK_KEY })).data.stepUpToken;
r = await call('POST', '/api/wallets/transfer', {
  idempotencyKey: OK_KEY, receiver: { userId: 'pin-recv' }, amountMinor: 15000, stepUpToken: okToken, tier: 'EDD',
});
ok('the correct token lets the payment through', r.status === 201, JSON.stringify(r.data).slice(0, 160));

console.log('\n5. lockout after repeated wrong guesses');
// Wipe the slate first: the successful verifies above reset the counter, and a
// run must be re-runnable. Re-enrolling clears the lock + attempts.
await call('POST', '/api/wallets/pin', { pin: '12345' });
for (let i = 0; i < 5; i++) {
  await call('POST', '/api/wallets/pin/verify', { pin: '00000', amountMinor: 100, receiverUserId: 'x', idempotencyKey: 'lock-' + Math.random().toString(36).slice(2, 8) });
}
r = await call('GET', '/api/wallets/pin');
ok('account locks after the attempt limit', r.data.locked === true, JSON.stringify(r.data));
r = await call('POST', '/api/wallets/pin/verify', { pin: '12345', amountMinor: 100, receiverUserId: 'x', idempotencyKey: 'after-lock' });
ok('even the right PIN is refused while locked', r.status === 429, JSON.stringify(r.data).slice(0, 120));

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);