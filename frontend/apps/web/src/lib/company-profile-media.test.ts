import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import {
  LINE,
  PHOTOS,
  PROJECT_PHOTO_IDS,
  RIBBON_PHOTOS,
  SERVICE_PHOTO_IDS,
  flashDelay,
  passTime,
  photoById,
  photoSrc,
  photosInGroup,
  productDelay,
  ribbonRows,
  stepIndex
} from './company-profile-media.ts';

const publicDir = new URL('../../public', import.meta.url);

test('every photo exists in both sizes and has alt text in English and Bangla', () => {
  const en = JSON.parse(readFileSync(new URL('../messages/en.json', import.meta.url), 'utf8')).CompanyProfile.media.alt;
  const bn = JSON.parse(readFileSync(new URL('../messages/bn.json', import.meta.url), 'utf8')).CompanyProfile.media.alt;
  for (const p of PHOTOS) {
    for (const size of ['lg', 'sm'] as const) assert.ok(existsSync(new URL(`.${photoSrc(p.id, size)}`, publicDir.href + '/')), `${p.id} ${size}`);
    assert.ok(en[p.id]?.length > 5, `en alt ${p.id}`);
    assert.ok(bn[p.id]?.length > 5, `bn alt ${p.id}`);
  }
});

test('the ribbon shows the 30 TOP VIDEO pictures, each once, with its small file and alt text in both languages', () => {
  const en = JSON.parse(readFileSync(new URL('../messages/en.json', import.meta.url), 'utf8')).CompanyProfile.media.alt;
  const bn = JSON.parse(readFileSync(new URL('../messages/bn.json', import.meta.url), 'utf8')).CompanyProfile.media.alt;
  assert.equal(RIBBON_PHOTOS.length, 30);
  assert.equal(new Set(RIBBON_PHOTOS.map((p) => p.id)).size, 30);
  for (const p of RIBBON_PHOTOS) {
    assert.ok(existsSync(new URL(`.${photoSrc(p.id, 'sm')}`, publicDir.href + '/')), `${p.id} sm`);
    assert.ok(en[p.id]?.length > 5, `en alt ${p.id}`);
    assert.ok(bn[p.id]?.length > 5, `bn alt ${p.id}`);
  }
  const [a, b] = ribbonRows(RIBBON_PHOTOS);
  assert.deepEqual([a.length, b.length], [15, 15]);
});

test('photo ids are unique and the unsafe photos are not in the catalogue', () => {
  assert.equal(new Set(PHOTOS.map((p) => p.id)).size, PHOTOS.length);
  for (const banned of ['29_corp_exec_award', '02_scada_csharp_s7net', '21_hmi_5plc_scoring', '48_hmi_melamine_easybuilder', 'corp_ceo_office']) {
    assert.equal(photoById(banned), undefined);
  }
});

test('each of the 18 projects and 6 services maps to a catalogue photo', () => {
  assert.equal(PROJECT_PHOTO_IDS.length, 18);
  assert.equal(SERVICE_PHOTO_IDS.length, 6);
  for (const id of [...PROJECT_PHOTO_IDS, ...SERVICE_PHOTO_IDS]) assert.ok(photoById(id), id);
  assert.equal(PROJECT_PHOTO_IDS[0], '03_scada_naturub_etp');
  assert.equal(PROJECT_PHOTO_IDS[3], '22_line_jamuna_paper');
  assert.equal(PROJECT_PHOTO_IDS[8], '07_mach_cnc_foam_live');
  assert.equal(PROJECT_PHOTO_IDS[16], '11_scada_getwell_blister');
  assert.equal(PROJECT_PHOTO_IDS[1], '26_scada_washing_assembly');
  assert.equal(PROJECT_PHOTO_IDS[11], '37_scada_ho_chiller_main');
  assert.equal(PROJECT_PHOTO_IDS[12], '34_hmi_bombay_epc');
});

test('groups partition the catalogue', () => {
  const total = (['scada', 'machines', 'lines', 'hmi'] as const).reduce((n, g) => n + photosInGroup(g).length, 0);
  assert.equal(total, PHOTOS.length);
  assert.equal(photosInGroup('all').length, PHOTOS.length);
});

test('ribbonRows keeps every photo exactly once', () => {
  const [a, b] = ribbonRows(PHOTOS);
  assert.equal(a.length + b.length, PHOTOS.length);
  assert.equal(new Set([...a, ...b].map((p) => p.id)).size, PHOTOS.length);
});

test('stepIndex wraps in both directions', () => {
  assert.equal(stepIndex(0, -1, 5), 4);
  assert.equal(stepIndex(4, 1, 5), 0);
  assert.equal(stepIndex(2, 1, 5), 3);
  assert.equal(stepIndex(0, 1, 0), 0);
});

test('line timing: products are evenly spaced and the flash follows the passing products', () => {
  const spacing = LINE.cycle / LINE.count;
  assert.equal(productDelay(0), -0);
  assert.equal(productDelay(1), -spacing);
  for (const f of LINE.stations) {
    const d = flashDelay(f);
    assert.ok(d >= 0 && d < spacing);
    // some product is at the station at d + k * spacing
    const hit = Array.from({ length: LINE.count }, (_, i) => passTime(f, productDelay(i))).some((t) => Math.abs(((t - d) % spacing + spacing) % spacing) < 1e-9 || Math.abs(((t - d) % spacing + spacing) % spacing - spacing) < 1e-9);
    assert.ok(hit);
  }
  // the rejected product reaches the reject station 2.4 s into the cycle
  assert.ok(Math.abs(passTime(LINE.stations[LINE.rejectStation]!, productDelay(LINE.rejectProduct)) - 2.4) < 1e-9);
});
