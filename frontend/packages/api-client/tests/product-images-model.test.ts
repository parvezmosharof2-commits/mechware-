import test from 'node:test';
import assert from 'node:assert/strict';
import { imageErrorText, moveImage, validateAlt, validateImageFile } from '../src/product-images-model.ts';

const MB = 1024 * 1024;
const err = (over: Partial<Parameters<typeof imageErrorText>[0]>) => ({ status: 400, code: null, message: '', fields: {}, ...over });

test('only JPG, PNG or WebP up to 5 MB, and at most 12 pictures', () => {
  assert.equal(validateImageFile('a.JPG', 1000), null);
  assert.equal(validateImageFile('a.webp', 5 * MB), null);
  assert.equal(validateImageFile('logo.svg', 1000), 'Choose a JPG, PNG or WebP picture.');
  assert.equal(validateImageFile('a.gif', 1000), 'Choose a JPG, PNG or WebP picture.');
  assert.equal(validateImageFile('noextension', 1000), 'Choose a JPG, PNG or WebP picture.');
  assert.equal(validateImageFile('a.png', 0), 'The file is empty.');
  assert.match(validateImageFile('a.png', 5 * MB + 1)!, /limit is 5 MB/);
  assert.match(validateImageFile('a.png', 1000, 12)!, /up to 12/);
});

test('moving a picture swaps it with its neighbour and stops at the ends', () => {
  assert.deepEqual(moveImage(['a', 'b', 'c'], 'b', -1), ['b', 'a', 'c']);
  assert.deepEqual(moveImage(['a', 'b', 'c'], 'b', 1), ['a', 'c', 'b']);
  assert.deepEqual(moveImage(['a', 'b', 'c'], 'a', -1), ['a', 'b', 'c']);
  assert.deepEqual(moveImage(['a', 'b', 'c'], 'c', 1), ['a', 'b', 'c']);
  assert.deepEqual(moveImage(['a', 'b'], 'x', 1), ['a', 'b']);
});

test('alt text needs English, both under the limit', () => {
  assert.equal(validateAlt('Front view', ''), null);
  assert.match(validateAlt('   ', 'সামনে')!, /English/);
  assert.match(validateAlt('x'.repeat(256), '')!, /255/);
});

test('errors read in plain words', () => {
  assert.equal(imageErrorText(err({ status: 409, code: 'IMAGE_EXISTS' })), 'This picture is already on the product.');
  assert.match(imageErrorText(err({ status: 409, code: 'LAST_IMAGE' })), /at least one picture/);
  assert.match(imageErrorText(err({ status: 413 })), /5 MB/);
  assert.match(imageErrorText(err({ status: 503, code: 'SCAN_UNAVAILABLE' })), /viruses/);
  assert.equal(imageErrorText(err({ fields: { file: 'The picture is too small.' } })), 'The picture is too small.');
  assert.match(imageErrorText(err({ status: null })), /connection/);
  assert.match(imageErrorText(err({ status: 500 })), /Nothing was changed/);
});
