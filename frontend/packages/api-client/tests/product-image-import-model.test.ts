import test from 'node:test';
import assert from 'node:assert/strict';
import {
  IMAGE_ZIP_MAX_BYTES, canImportPictures, checkZipFile, entryStatus, importSummary, nextZipKey, reportToCsv, zipImportErrorText,
  type ImageImportEntry, type ImageImportReport
} from '../src/product-image-import-model.ts';

const entry = (over: Partial<ImageImportEntry> = {}): ImageImportEntry =>
  ({ file: 'AB-1.jpg', sku: 'AB-1', productId: 'p1', productTitle: 'Contactor', order: 1, result: 'add', code: null, message: '', ...over });
const report = (over: Partial<ImageImportReport> = {}): ImageImportReport =>
  ({ committed: false, replayed: false, toAdd: 3, refused: 1, ignored: 2, productsChanged: 2, entries: [], ...over });

test('only a non-empty .zip up to 50 MB can be sent', () => {
  assert.equal(checkZipFile({ name: 'pictures.ZIP', size: 1000 }), null);
  assert.equal(checkZipFile({ name: 'pictures.zip', size: IMAGE_ZIP_MAX_BYTES }), null);
  assert.equal(checkZipFile(null), 'zip.missing');
  assert.equal(checkZipFile({ name: 'pictures.rar', size: 1000 }), 'zip.notZip');
  assert.equal(checkZipFile({ name: 'a.zip', size: 0 }), 'zip.empty');
  assert.equal(checkZipFile({ name: 'a.zip', size: IMAGE_ZIP_MAX_BYTES + 1 }), 'zip.tooLarge');
});

test('each entry gets a status word, a tone and a sentence', () => {
  assert.deepEqual(entryStatus(entry(), false).label, 'Will be added');
  assert.deepEqual(entryStatus(entry(), true).label, 'Added');
  assert.equal(entryStatus(entry({ result: 'refused', message: 'Too small.' }), false).text, 'Too small.');
  assert.equal(entryStatus(entry({ result: 'refused' }), true).tone, 'fault');
  assert.equal(entryStatus(entry({ result: 'ignored', message: 'Ignored (folder or hidden file).' }), false).tone, 'muted');
});

test('the summary counts pictures and products, before and after the import', () => {
  assert.equal(importSummary(report()), 'Ready to add 3 pictures for 2 products. 1 not added, 2 ignored.');
  assert.equal(importSummary(report({ committed: true, toAdd: 1, productsChanged: 1, refused: 0, ignored: 0 })), 'Added 1 picture for 1 product.');
});

test('Import is offered only when the check found something to add and it has not been imported yet', () => {
  assert.equal(canImportPictures(null), false);
  assert.equal(canImportPictures(report({ toAdd: 0 })), false);
  assert.equal(canImportPictures(report({ committed: true })), false);
  assert.equal(canImportPictures(report()), true);
});

test('the CSV quotes commas and defuses spreadsheet formulas', () => {
  const csv = reportToCsv([entry({ file: '=HYPERLINK("x")', message: 'a, b' })]);
  const lines = csv.split('\r\n');
  assert.equal(lines[0], 'file,sku,product,picture,result,code,message');
  assert.equal(lines[1], `"'=HYPERLINK(""x"")",AB-1,Contactor,1,add,,"a, b"`);
});

test('one key per distinct file: a retry reuses it, another file gets a new one', () => {
  let n = 0;
  const fresh = () => `k${++n}`;
  const a = nextZipKey(null, { name: 'a.zip', size: 10, lastModified: 1 }, fresh);
  assert.equal(nextZipKey(a, { name: 'a.zip', size: 10, lastModified: 1 }, fresh).key, a.key);
  assert.notEqual(nextZipKey(a, { name: 'a.zip', size: 11, lastModified: 1 }, fresh).key, a.key);
});

test('failures are told in plain words', () => {
  assert.match(zipImportErrorText({ status: 413, code: 'ZIP_TOO_LARGE', message: '' }), /250 MB/);
  assert.match(zipImportErrorText({ status: 413, code: 'FILE_TOO_LARGE', message: '' }), /50 MB/);
  assert.match(zipImportErrorText({ status: 409, code: 'IDEMPOTENCY_KEY_REUSED', message: '' }), /already sent/);
  assert.equal(zipImportErrorText({ status: 400, code: null, message: 'The zip has more than 200 files.' }), 'The zip has more than 200 files.');
  assert.match(zipImportErrorText({ status: 503, code: 'SCAN_UNAVAILABLE', message: '' }), /viruses/);
  assert.match(zipImportErrorText({ status: null, code: null, message: '' }), /Could not reach/);
});
