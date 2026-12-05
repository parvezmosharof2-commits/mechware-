import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bracketAfter, trimChars } from '../src/text.ts';
import { flagsFromMessage } from '../src/quote-approval-model.ts';
import { slugFromName } from '../src/catalog-taxonomy-model.ts';

test('trimChars trims only the given characters at both ends', () => {
  assert.equal(trimChars('--a-b--', '-'), 'a-b');
  assert.equal(trimChars('.-INV-1.-', '-.'), 'INV-1');
  assert.equal(trimChars('----', '-'), '');
  assert.equal(trimChars('', '-'), '');
  assert.equal(trimChars('abc', '-'), 'abc');
});

test('bracketAfter reads a labelled list, case-insensitive, with optional spaces', () => {
  assert.deepEqual(bracketAfter('x Below the floor:  [a, b]; y', 'below the floor:'), { inner: 'a, b', end: 26 });
  assert.equal(bracketAfter('below the floor: a, b', 'below the floor:'), null);
  assert.equal(bracketAfter('below the floor: [a, b', 'below the floor:'), null);
  assert.equal(bracketAfter('nothing', 'below the floor:'), null);
});

test('flagsFromMessage keeps the server message shape', () => {
  const a = '11111111-2222-3333-4444-555555555555', b = 'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE';
  assert.deepEqual(flagsFromMessage(`Tick them first. Below the floor: [${a}]; over the discount authority: [${b}].`),
    { belowFloorLineIds: [a], overAuthorityLineIds: [b.toLowerCase()] });
  assert.deepEqual(flagsFromMessage('below the floor: []; over the discount authority: []'), { belowFloorLineIds: [], overAuthorityLineIds: [] });
  assert.equal(flagsFromMessage('Below the floor: [x] over the discount authority: [y]'), null);   // no ';'
  assert.equal(flagsFromMessage('Below the floor: [x]; something else: [y]'), null);
  assert.equal(flagsFromMessage(null), null);
});

test('long crafted inputs stay fast (no quadratic backtracking)', () => {
  const dashes = '-'.repeat(100_000) + 'x';
  const t0 = performance.now();
  assert.equal(trimChars(dashes, '-'), 'x');
  assert.equal(slugFromName(dashes), 'x');
  assert.equal(flagsFromMessage('below the floor:' + ' '.repeat(100_000) + '[' + ' '.repeat(100_000)), null);
  assert.ok(performance.now() - t0 < 500, `took ${Math.round(performance.now() - t0)} ms`);
});
