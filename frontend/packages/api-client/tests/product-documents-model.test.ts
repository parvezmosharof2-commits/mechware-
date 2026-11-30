import test from 'node:test';
import assert from 'node:assert/strict';
import { documentErrorText, documentKindLabel, formatFileSize, validateDocumentFile } from '../src/product-documents-model.ts';

const MB = 1024 * 1024;
const err = (over: Partial<Parameters<typeof documentErrorText>[0]>) => ({ status: 400, code: null, message: '', fields: {}, ...over });

test('file sizes read in B, KB and MB', () => {
  assert.equal(formatFileSize(500), '500 B');
  assert.equal(formatFileSize(1536), '1.5 KB');
  assert.equal(formatFileSize(5 * MB), '5.0 MB');
});

test('kind labels', () => {
  assert.equal(documentKindLabel('cad'), 'CAD model');
  assert.equal(documentKindLabel('Datasheet'), 'Datasheet');
  assert.equal(documentKindLabel('other'), 'other');
});

test('the extension must match the kind, case-insensitively', () => {
  assert.equal(validateDocumentFile('datasheet', 'A.PDF', 1000), null);
  assert.equal(validateDocumentFile('cad', 'part.stp', 1000), null);
  assert.equal(validateDocumentFile('certificate', 'scan.jpeg', 1000), null);
  assert.match(validateDocumentFile('datasheet', 'part.step', 1000)!, /ending in \.pdf/);
  assert.match(validateDocumentFile('cad', 'noextension', 1000)!, /ending in \.step, \.stp/);
});

test('empty, oversize and full-product files are refused with their limit', () => {
  assert.equal(validateDocumentFile('datasheet', 'a.pdf', 0), 'The file is empty.');
  assert.equal(validateDocumentFile('datasheet', 'a.pdf', 25 * MB), null);
  assert.match(validateDocumentFile('datasheet', 'a.pdf', 25 * MB + 1)!, /limit for this kind is 25 MB/);
  assert.match(validateDocumentFile('certificate', 'a.png', 11 * MB)!, /10 MB/);
  assert.match(validateDocumentFile('datasheet', 'a.pdf', 10, 20)!, /at most 20/);
});

test('server refusals become plain words', () => {
  assert.match(documentErrorText(err({ status: 409, code: 'DOCUMENT_EXISTS' })), /already attached/);
  assert.match(documentErrorText(err({ status: 413, code: 'FILE_TOO_LARGE', message: 'The file is larger than the 25 MB limit for this kind of document.' })), /25 MB/);
  assert.match(documentErrorText(err({ status: 503, code: 'SCAN_UNAVAILABLE' })), /could not be scanned/);
  assert.equal(documentErrorText(err({ fields: { file: 'The file contains malware and was not accepted.' } })), 'The file contains malware and was not accepted.');
  assert.match(documentErrorText(err({ status: 403 })), /catalog\.manage/);
  assert.match(documentErrorText(err({ status: null })), /Could not reach/);
});
