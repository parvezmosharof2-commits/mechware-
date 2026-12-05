import test from 'node:test';
import assert from 'node:assert/strict';
import {
  IMPORT_MAX_BYTES, checkImportFile, csvCell, errorsToCsv, isGuid, pictureDownloadQuery, pictureDownloadSummary, picturesFinished, sellerPickQuery
} from '../src/catalog-import-model.ts';

test('client-side file checks: csv only, not empty, at most 10 MB', () => {
  assert.equal(checkImportFile(null), 'file.missing');
  assert.equal(checkImportFile({ name: 'a.xlsx', size: 10 }), 'file.notCsv');
  assert.equal(checkImportFile({ name: 'a.csv.exe', size: 10 }), 'file.notCsv');
  assert.equal(checkImportFile({ name: 'a.csv', size: 0 }), 'file.empty');
  assert.equal(checkImportFile({ name: 'A.CSV', size: IMPORT_MAX_BYTES }), null);
  assert.equal(checkImportFile({ name: 'a.csv', size: IMPORT_MAX_BYTES + 1 }), 'file.tooLarge');
});

test('seller id must be a GUID', () => {
  assert.equal(isGuid(' 3f2504e0-4f89-41d3-9a0c-0305e82c3301 '), true);
  assert.equal(isGuid('not-a-guid'), false);
  assert.equal(isGuid(''), false);
});

test('csv cells: formula starts get a quote, special characters are quoted', () => {
  for (const s of ['=1+1', '+1', '-1', '@x', '\tx', '\rx']) assert.ok(csvCell(s).replace(/^"/, '').startsWith("'"), s);
  assert.equal(csvCell('plain'), 'plain');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(7), '7');
  assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
});

test('error csv: header, null column, escaping', () => {
  const csv = errorsToCsv([
    { row: 0, column: null, code: 'MISSING_COLUMN', message: 'Missing "sku"' },
    { row: 3, column: 'sku', code: 'FORMULA_INJECTION', message: '=cmd' }
  ]);
  assert.equal(csv, 'row,column,code,message\r\n0,,MISSING_COLUMN,"Missing ""sku"""\r\n3,sku,FORMULA_INJECTION,\'=cmd\r\n');
});

test('seller picker query: approved only, trimmed search, page size capped at 50', () => {
  assert.equal(sellerPickQuery(''), 'status=approved&page=1&pageSize=50');
  assert.equal(sellerPickQuery('  Alpha & Co ', 2), 'status=approved&q=Alpha+%26+Co&page=2&pageSize=50');
  assert.equal(sellerPickQuery('x', 0, 500), 'status=approved&q=x&page=1&pageSize=50');
  assert.equal(sellerPickQuery('', 1, 0), 'status=approved&page=1&pageSize=1');
});

test('picture downloads: query, finished and the spoken summary', () => {
  assert.equal(pictureDownloadQuery('abc', 2), 'importId=abc&page=2&pageSize=50');
  assert.equal(pictureDownloadQuery('abc', 0, true), 'importId=abc&page=1&pageSize=50&status=refused');
  assert.equal(picturesFinished({ queued: 0, downloading: 1 }), false);
  assert.equal(picturesFinished({ queued: 0, downloading: 0 }), true);
  assert.equal(pictureDownloadSummary({ total: 5, queued: 2, downloading: 1, added: 1, refused: 1 }), 'Downloading pictures: 2 of 5 done (1 picture added, 1 not added).');
  assert.equal(pictureDownloadSummary({ total: 3, queued: 0, downloading: 0, added: 3, refused: 0 }), 'All 3 pictures added.');
  assert.equal(pictureDownloadSummary({ total: 3, queued: 0, downloading: 0, added: 1, refused: 2 }), 'Finished: 1 picture added, 2 not added. See the reasons below.');
});
