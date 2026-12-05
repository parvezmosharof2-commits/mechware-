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
  mergeRibbon,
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
  for (const id of PROJECT_PHOTO_IDS) assert.ok(photoById(id), id);
  for (const id of SERVICE_PHOTO_IDS) assert.ok(photoById(id) ?? RIBBON_PHOTOS.find((p) => p.id === id), id);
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

test('mergeRibbon: staff photos first, then the built-in ones; Bangla alt falls back to English', () => {
  const hex = 'a'.repeat(32);
  const up = [
    { id: hex, altEn: 'A panel', altBn: 'প্যানেল', thumbUrl: `/api/v1/storefront/company-profile/photos/${hex}/thumb` },
    { id: 'b'.repeat(32), altEn: 'A robot', altBn: null, thumbUrl: `/api/v1/storefront/company-profile/photos/${'b'.repeat(32)}/thumb` }
  ];
  const built = [{ id: 'tv01', group: 'lines' as const, pos: '50% 30%' }];
  const en = mergeRibbon(up, built, 'en', { tv01: 'Line' }, 'http://api.test/');
  assert.deepEqual(en.map((i) => i.alt), ['A panel', 'A robot', 'Line']);
  assert.equal(en[0]!.src, `http://api.test/api/v1/storefront/company-profile/photos/${hex}/thumb`);
  assert.equal(en[2]!.src, photoSrc('tv01', 'sm'));
  assert.equal(en[2]!.pos, '50% 30%');
  const bn = mergeRibbon(up, built, 'bn', {}, '');
  assert.deepEqual(bn.map((i) => i.alt), ['প্যানেল', 'A robot', '']);
  assert.equal(new Set(bn.map((i) => i.key)).size, 3);
});

test('mergeRibbon: a failed, empty or malformed upload list gives only the built-in photos', () => {
  const built = RIBBON_PHOTOS.slice(0, 3);
  for (const bad of [[], undefined, null, 'oops', { data: [] }, [null, 1, {}, { id: 'x', altEn: 'a', thumbUrl: 'https://evil.test/x.jpg' }, { id: 'y', altEn: 'a', thumbUrl: '/api/v1/storefront/company-profile/photos/zzz' }]]) {
    const items = mergeRibbon(bad, built, 'en', {}, 'http://api.test');
    assert.deepEqual(items.map((i) => i.key), built.map((p) => p.id));
  }
});

test('mergeRibbon: a duplicate id is shown once', () => {
  const id = 'c'.repeat(32);
  const u = { id, altEn: 'x', thumbUrl: `/api/v1/storefront/company-profile/photos/${id}/thumb` };
  assert.equal(mergeRibbon([u, u], [], 'en', {}).length, 1);
});
