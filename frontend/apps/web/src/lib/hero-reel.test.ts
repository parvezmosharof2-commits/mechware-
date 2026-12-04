import test from 'node:test';
import assert from 'node:assert/strict';
import { REEL_TAGS, reelLength, shotAt } from './hero-reel.ts';

test('the reel has 30 shots and lasts 57.5 s, like the rendered video', () => {
  assert.equal(REEL_TAGS.length, 30);
  assert.ok(Math.abs(reelLength(REEL_TAGS.length) - 57.5) < 1e-9);
});

test('the tag changes halfway through each cross-fade', () => {
  assert.equal(shotAt(0).index, 0);
  assert.equal(shotAt(2.1).index, 0); // fade into shot 2 runs 1.9..2.4
  assert.equal(shotAt(2.2).index, 1);
  assert.equal(shotAt(57.5).index, 29);
  assert.equal(shotAt(99).index, 29);
  assert.equal(shotAt(-1).index, 0);
});

test('the progress line runs from one tag change to the next', () => {
  assert.equal(shotAt(0).progress, 0);
  assert.ok(Math.abs(shotAt(2.149).progress - 1) < 0.001);
  assert.ok(shotAt(2.151).progress < 0.001);
  assert.equal(shotAt(57.5).progress, 1);
  const mid = shotAt(3.1); // shot 1 shows 2.15..4.05
  assert.equal(mid.index, 1);
  assert.ok(mid.progress > 0.45 && mid.progress < 0.55);
});

test('an empty reel never breaks', () => {
  assert.deepEqual(shotAt(3, 0), { index: 0, progress: 0 });
});
