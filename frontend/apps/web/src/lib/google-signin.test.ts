import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GOOGLE_TEXT,
  credentialFrom,
  googleClientId,
  googleErrorKey,
  googleText,
  gsiButtonWidth,
  MAX_CREDENTIAL_LENGTH
} from './google-signin.ts';

const problem = (status: number, code?: string) => ({ type: 't', title: 't', status, detail: 'd', ...(code ? { error: { code, message: 'raw server text', details: [] } } : {}) });

test('client id: empty or blank means Google sign-in is off', () => {
  for (const v of [undefined, null, '', '   ']) assert.equal(googleClientId(v), null);
  assert.equal(googleClientId(' 123-abc.apps.googleusercontent.com '), '123-abc.apps.googleusercontent.com');
});

test('button width stays inside Google\'s 200-400 px range', () => {
  assert.equal(gsiButtonWidth(264), 264);
  assert.equal(gsiButtonWidth(150), 200);
  assert.equal(gsiButtonWidth(600), 400);
  assert.equal(gsiButtonWidth(0), 400);
  assert.equal(gsiButtonWidth(Number.NaN), 400);
  assert.equal(gsiButtonWidth(263.6), 264);
});

test('credential: only a three-part token string within 8 KB is accepted', () => {
  assert.equal(credentialFrom({ credential: 'a.b.c', select_by: 'btn' }), 'a.b.c');
  assert.equal(credentialFrom({ credential: '  a.b.c ' }), 'a.b.c');
  for (const bad of [null, undefined, 'a.b.c', {}, { credential: 42 }, { credential: '' }, { credential: 'a.b' }, { credential: 'a.b.c.d' }]) {
    assert.equal(credentialFrom(bad), null, JSON.stringify(bad));
  }
  const huge = `${'a'.repeat(MAX_CREDENTIAL_LENGTH)}.b.c`;
  assert.equal(credentialFrom({ credential: huge }), null);
});

test('the three Google codes and the account refusals map to their own plain messages', () => {
  assert.equal(googleErrorKey(problem(403, 'GOOGLE_SIGNIN_DISABLED')), 'disabled');
  assert.equal(googleErrorKey(problem(409, 'GOOGLE_ACCOUNT_MISMATCH')), 'mismatch');
  assert.equal(googleErrorKey(problem(409, 'GOOGLE_SIGNIN_IN_PROGRESS')), 'inProgress');
  assert.equal(googleErrorKey(problem(403, 'PASSWORD_AND_2FA_REQUIRED')), 'passwordAndTotp');
  assert.equal(googleErrorKey(problem(409, 'EMAIL_NOT_VERIFIED')), 'emailNotVerified');
  assert.equal(googleErrorKey(problem(403, 'ACCOUNT_DISABLED')), 'accountDisabled');
});

test('statuses without a known code, and network failures', () => {
  assert.equal(googleErrorKey(problem(400, 'VALIDATION_FAILED')), 'rejected');
  assert.equal(googleErrorKey(problem(401)), 'rejected');
  assert.equal(googleErrorKey(problem(429)), 'tooMany');
  assert.equal(googleErrorKey(problem(500, 'INTERNAL')), 'generic');
  assert.equal(googleErrorKey(new TypeError('Failed to fetch')), 'network');
  assert.equal(googleErrorKey(undefined), 'network');
  assert.equal(googleErrorKey({ status: 0 }), 'network');
});

test('every message exists in English and Bangla and never shows a raw code', () => {
  for (const [key, text] of Object.entries(GOOGLE_TEXT)) {
    assert.ok(text.en.trim() && text.bn.trim(), key);
    assert.notEqual(text.en, text.bn, key);
    assert.doesNotMatch(`${text.en} ${text.bn}`, /[A-Z]{3,}_[A-Z_]+/, key);
  }
  assert.equal(googleText('mismatch', 'bn'), GOOGLE_TEXT.mismatch.bn);
});
