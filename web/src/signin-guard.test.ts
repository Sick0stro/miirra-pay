// Unit tests for the sign-in staleness guard's pure logic.
// Run: node --experimental-strip-types web/src/signin-guard.test.ts
import {
  isStaleSignInError,
  signInErrorSignature,
  STALE_SIGN_IN_MESSAGE,
  RESUME_RESTART_MS,
} from './signin-guard.ts';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => {
  if (cond) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name, extra !== undefined ? JSON.stringify(extra) : ''); }
};

console.log('\n== detects the reported Clerk error ==');
ok('global error with the exact message',
  isStaleSignInError({ global: [{ code: 'sign_in_exists', message: 'Update operations are not allowed on older sign ins' }] }));
ok('code match even without the message',
  isStaleSignInError({ global: [{ code: 'sign_in_stale' }] }));
ok('longMessage match too',
  isStaleSignInError({ global: [{ longMessage: 'Update operations are not allowed on older sign ins.' }] }));
ok('field-level error (the code field, i.e. the OTP step)',
  isStaleSignInError({ identifier: null, password: null, code: { code: 'sign_in_expired', message: 'Update operations are not allowed on older sign ins' } }));
ok('password-field error',
  isStaleSignInError({ identifier: null, password: { code: 'sign_in_stale', message: '' }, code: null }));

console.log('\n== does NOT fire on ordinary errors ==');
ok('wrong OTP code is not a stale attempt',
  !isStaleSignInError({ global: null, identifier: null, password: null, code: { code: 'form_code_incorrect', message: 'Incorrect code' } }));
ok('identifier not found is not a stale attempt',
  !isStaleSignInError({ global: [{ code: 'form_identifier_not_found', message: "We couldn't find that account" }] }));
ok('a rate-limit error is not a stale attempt',
  !isStaleSignInError({ global: [{ code: 'too_many_requests', message: 'Too many requests' }] }));
ok('a password error is not a stale attempt',
  !isStaleSignInError({ global: null, identifier: null, password: { code: 'form_password_incorrect', message: 'Password is incorrect' }, code: null }));
ok('null errors', !isStaleSignInError(null));
ok('undefined errors', !isStaleSignInError(undefined));
ok('empty object', !isStaleSignInError({}));
ok('global is not an array', !isStaleSignInError({ global: 'nope' }));
ok('errors from a different resource shape', !isStaleSignInError({ username: { message: 'older sign ins' } }));

console.log('\n== signature keeps recovery to one restart per failure ==');
const e1 = { global: [{ code: 'sign_in_stale', message: 'Update operations are not allowed on older sign ins' }] };
const e2 = { global: [{ code: 'sign_in_expired', message: 'Update operations are not allowed on older sign ins' }] };
ok('same error object -> same signature', signInErrorSignature(e1) === signInErrorSignature(e1));
ok('a different stale error -> a different signature', signInErrorSignature(e1) !== signInErrorSignature(e2));
ok('signature survives null', typeof signInErrorSignature(null) === 'string');
ok('circular-ish input does not throw', typeof signInErrorSignature({ a: undefined }) === 'string');

console.log('\n== constants are sane ==');
ok('the message regex is case-insensitive', STALE_SIGN_IN_MESSAGE.test('update operations ARE not allowed on OLDER sign ins'));
ok('the message regex does not match unrelated text', !STALE_SIGN_IN_MESSAGE.test('Update operations are not allowed'));
ok('resume threshold is measured in minutes, not seconds', RESUME_RESTART_MS === 60_000, RESUME_RESTART_MS);

console.log('\nRESULT: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);