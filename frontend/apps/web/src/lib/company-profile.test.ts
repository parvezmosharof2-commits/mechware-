import test from 'node:test';
import assert from 'node:assert/strict';
import { contactLines, countAt, countByTech, easeOutCubic, formatCount, isProfilePath, mailHref, telHref, webHref } from './company-profile.ts';

test('formatCount uses Bengali digits for bn and rounds safely', () => {
  assert.equal(formatCount(100, 'en'), '100');
  assert.equal(formatCount(100, 'bn'), '১০০');
  assert.equal(formatCount(12.6, 'en'), '13');
  assert.equal(formatCount(-4, 'en'), '0');
  assert.equal(formatCount(Number.NaN, 'en'), '0');
});

test('count-up eases from 0 to the target and clamps', () => {
  assert.equal(easeOutCubic(-1), 0);
  assert.equal(easeOutCubic(2), 1);
  assert.equal(countAt(100, 0, 1200), 0);
  assert.equal(countAt(100, 1200, 1200), 100);
  assert.equal(countAt(100, 5000, 1200), 100);
  assert.ok(countAt(100, 600, 1200) > 50, 'ease-out passes half-way early');
  assert.equal(countAt(30, 10, 0), 30);
});

test('link helpers accept plain values and refuse unsafe ones', () => {
  assert.equal(telHref('+88 01700-000000'), 'tel:+8801700000000');
  assert.equal(telHref('01700 000000'), 'tel:01700000000');
  assert.equal(telHref('n/a'), null);
  assert.equal(mailHref('sales@example.com'), 'mailto:sales@example.com');
  assert.equal(mailHref('not an email'), null);
  assert.equal(webHref('linkedin.com/company/example'), 'https://linkedin.com/company/example');
  assert.equal(webHref('javascript:alert(1)'), null);
});

test('contactLines hides empty values and picks the address in the page language', () => {
  assert.deepEqual(contactLines({}, 'en'), []);
  assert.deepEqual(contactLines({ phone: '  ', email: '' }, 'en'), []);
  const env = { phone: '+88 01700-000000', email: 'a@b.co', addressEn: 'Dhaka', addressBn: 'ঢাকা', linkedin: 'https://www.linkedin.com/company/x/' };
  const en = contactLines(env, 'en');
  assert.deepEqual(en.map((l) => l.kind), ['phone', 'email', 'address', 'linkedin']);
  assert.equal(en[2]!.text, 'Dhaka');
  assert.equal(en[3]!.text, 'linkedin.com/company/x');
  assert.equal(contactLines(env, 'bn')[2]!.text, 'ঢাকা');
  assert.equal(contactLines({ addressEn: 'Dhaka' }, 'bn')[0]!.text, 'Dhaka');
  assert.deepEqual(contactLines({ linkedin: 'javascript:alert(1)' }, 'en'), []);
});

test('countByTech counts in chip order and drops empty technologies', () => {
  const projects = [{ techKey: 'delta' }, { techKey: 'siemens' }, { techKey: 'siemens' }] as const;
  assert.deepEqual(countByTech([...projects]), [
    { key: 'siemens', count: 2 },
    { key: 'delta', count: 1 }
  ]);
});

test('isProfilePath matches the company profile in both languages and nothing else', () => {
  for (const p of ['/company-profile', '/bn/company-profile', '/en/company-profile', '/company-profile/', '/company-profile?x=1', '/bn/company-profile#projects']) assert.equal(isProfilePath(p), true, p);
  for (const p of ['/', '/bn', '/search?q=company-profile', '/company-profile/edit', '/products/company-profile', '/bnx/company-profile']) assert.equal(isProfilePath(p), false, p);
});
