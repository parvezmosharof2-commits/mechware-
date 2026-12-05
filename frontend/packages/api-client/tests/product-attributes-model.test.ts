import test from 'node:test';
import assert from 'node:assert/strict';
import { attributesBody, attributesChanged, attributesErrorText, rowsFromAttributes, validateAttributeRows, type AttributeDefinition, type AttributeRow } from '../src/product-attributes-model.ts';

const def = (code: string, dataType: string, unit: string | null = null): AttributeDefinition => ({ code, nameEn: code, nameBn: code, dataType, unit });
const defs = [def('power', 'number', 'kW'), def('ip', 'string'), def('atex', 'boolean'), def('temp', 'range', 'C')];
const row = (code: string, value: string, max = ''): AttributeRow => ({ key: code + value, code, value, max });

test('valid rows pass', () => {
  assert.deepEqual(validateAttributeRows([row('power', '0.75'), row('ip', 'IP65'), row('atex', 'true')], defs), {});
  assert.deepEqual(validateAttributeRows([row('temp', '10', '25.5')], defs), {});
});

test('duplicates, empty, bad numbers and backwards ranges are marked on the right row', () => {
  const e = validateAttributeRows([row('power', '1'), row('power', '2'), row('ip', ' '), row('power', '1,5'), row('temp', '30', '20'), row('', ''), row('nope', 'x')], defs);
  assert.match(e['attributes[1].code'], /already listed/);
  assert.match(e['attributes[2].value'], /Enter a value/);
  assert.match(e['attributes[3].value'], /decimal point/);
  assert.match(e['attributes[4].value'], /cannot be above/);
  assert.match(e['attributes[5].code'], /Choose/);
  assert.match(e['attributes[6].code'], /not defined/);
  assert.equal(e['attributes[0].value'], undefined);
});

test('more than 100 rows is refused', () => {
  const rows = Array.from({ length: 101 }, (_, i) => row('ip', String(i)));
  assert.match(validateAttributeRows(rows, defs).attributes, /at most 100/);
});

test('request body sends text values; a range is min-max; a number or range carries the attribute unit (the server refuses a bare number)', () => {
  const b = attributesBody([row('power', ' 0.75 '), row('temp', '10', '25'), row('atex', 'false')], defs, 7);
  assert.deepEqual(b, { expectedVersion: 7, attributes: [{ code: 'power', value: '0.75 kW' }, { code: 'temp', value: '10-25 C' }, { code: 'atex', value: 'false' }] });
});

test('saved values become rows', () => {
  const base = { nameEn: '', nameBn: '', valueBn: '', numericValue: null, numericMax: null, unit: null };
  const rows = rowsFromAttributes([
    { ...base, code: 'power', dataType: 'number', valueEn: '0.75 kW', numericValue: 0.75 },
    { ...base, code: 'temp', dataType: 'range', valueEn: '10-25 C', numericValue: 10, numericMax: 25 },
    { ...base, code: 'atex', dataType: 'boolean', valueEn: 'No' },
    { ...base, code: 'ip', dataType: 'string', valueEn: 'IP65' }
  ]);
  assert.deepEqual(rows.map((r) => [r.code, r.value, r.max]), [['power', '0.75', ''], ['temp', '10', '25'], ['atex', 'false', ''], ['ip', 'IP65', '']]);
});

test('change detection ignores order and padding', () => {
  assert.equal(attributesChanged([row('a', '1'), row('b', '2')], [row('b', '2 '), row('a', '1')]), false);
  assert.equal(attributesChanged([row('a', '1')], [row('a', '2')]), true);
});

test('error words', () => {
  assert.match(attributesErrorText({ status: 409, code: 'PRODUCT_STALE', message: '' }), /Someone else changed/);
  assert.match(attributesErrorText({ status: 403, code: null, message: '' }), /catalog\.manage/);
  assert.match(attributesErrorText({ status: null, code: null, message: '' }), /Could not reach/);
});
