import assert from 'node:assert/strict';
import test from 'node:test';
import { ADDRESS_LIMITS, counterText, lengthProblem, saveSummaryTitle } from './address-limits.ts';

test('limits match the server columns', () => {
  assert.equal(ADDRESS_LIMITS.label, 50);
  assert.equal(ADDRESS_LIMITS.line1, 255);
});

test('a text over the limit says how long it is and what the limit is', () => {
  assert.equal(lengthProblem('en', 'A'.repeat(58), 50), 'Too long: 58 characters, the limit is 50.');
  assert.equal(lengthProblem('en', 'A'.repeat(50), 50), null);
  assert.equal(lengthProblem('en', `  ${'A'.repeat(50)}  `, 50), null, 'spaces around the text are not sent');
  assert.match(lengthProblem('bn', 'A'.repeat(58), 50) ?? '', /৫৮/);
});

test('counter and summary exist in both languages', () => {
  assert.equal(counterText('en', 12, 50), '12 of 50 characters');
  assert.match(counterText('bn', 12, 50), /অক্ষর/);
  assert.notEqual(saveSummaryTitle('en'), saveSummaryTitle('bn'));
});
