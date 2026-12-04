import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { CASES, FEATURED_KEYS, SECTOR_KEYS, buildTimeline, captionIndex, caseSrc, caseVideoSrc, countBySector, coverPhoto, isCasePhoto, sectorOf, videoCount } from './company-profile-cases.ts';
import { COMPANIES } from './company-profile.ts';

test('every case has a unique key and at least one photo; the first 18 are the PowerPoint projects in order', () => {
  assert.equal(new Set(CASES.map((c) => c.key)).size, CASES.length);
  for (const c of CASES) assert.ok(c.photos.length >= 1, c.key);
  assert.deepEqual(CASES.slice(0, 18).map((c) => c.project), Array.from({ length: 18 }, (_, i) => i));
  assert.ok(CASES.slice(18).every((c) => c.project === undefined && c.tech));
});

test('photo urls: case photos live in cases/, shared photos stay where they were', () => {
  assert.equal(isCasePhoto('n01-2'), true);
  assert.equal(isCasePhoto('p13-5'), true);
  assert.equal(isCasePhoto('39_line_etp_commissioning'), false);
  assert.equal(caseSrc('n01-2', 'sm'), '/company-profile/cases/sm/n01-2.webp');
  assert.equal(caseSrc('39_line_etp_commissioning', 'lg'), '/company-profile/lg/39_line_etp_commissioning.webp');
  assert.equal(caseVideoSrc('n05'), '/company-profile/cases/loop/n05.mp4');
});

test('captions line up with the case photos only', () => {
  const c = CASES.find((x) => x.key === 'n05')!;
  assert.equal(coverPhoto(c), '42_line_beverage_plant');
  assert.equal(captionIndex(c, '42_line_beverage_plant'), -1);
  assert.equal(captionIndex(c, 'n05-1'), 0);
  assert.equal(captionIndex(c, 'n05-4'), 3);
});

test('timeline covers every year between the first and last dated case, with honest spacing', () => {
  const t = buildTimeline();
  assert.equal(t[0]!.at, 0);
  assert.equal(t[t.length - 1]!.at, 100);
  assert.deepEqual(t.map((y) => y.year), Array.from({ length: t.length }, (_, i) => t[0]!.year + i));
  assert.equal(t.reduce((n, y) => n + y.keys.length, 0), CASES.filter((c) => c.year).length);
  assert.deepEqual(buildTimeline([]), []);
  assert.equal(buildTimeline([{ key: 'a', year: 2024, photos: ['x'], video: false }])[0]!.at, 50);
});

test('video count matches the loop files we ship', () => {
  assert.equal(videoCount(), 16); // p04, p13, n01..n11, n16, n19 and n21
});

test('every photo and loop named by a case exists in public/', () => {
  const root = fileURLToPath(new URL('../../public', import.meta.url));
  for (const c of CASES) {
    for (const id of c.photos) for (const size of ['lg', 'sm'] as const) assert.ok(existsSync(root + caseSrc(id, size)), caseSrc(id, size));
    if (c.video) assert.ok(existsSync(root + caseVideoSrc(c.key)), c.key);
  }
});

test('featured projects exist, have photos and are not repeated', () => {
  assert.equal(FEATURED_KEYS.length, 5);
  assert.equal(new Set(FEATURED_KEYS).size, FEATURED_KEYS.length);
  for (const k of FEATURED_KEYS) {
    const c = CASES.find((x) => x.key === k);
    assert.ok(c, k);
    assert.ok(c.photos.length >= 4, `${k} needs a cover and three more photos for the thumbnails`);
  }
});

test('industry chips: every chip has cases and the chips plus the unlisted cases add up to all cases', () => {
  const chips = countBySector();
  assert.ok(chips.length >= 6);
  assert.ok(chips.every((c) => c.count > 0 && SECTOR_KEYS.includes(c.key)));
  const other = CASES.filter((c) => sectorOf(c) === 'other').length;
  assert.equal(chips.reduce((n, c) => n + c.count, 0) + other, CASES.length);
  assert.ok(other < CASES.length / 2, 'most cases belong to a chip');
});

test('company names are unique, non-empty and the list is long enough to be the "Clients served" figure', () => {
  assert.equal(new Set(COMPANIES).size, COMPANIES.length);
  assert.ok(COMPANIES.every((n) => n.trim() === n && n.length > 1));
  assert.ok(COMPANIES.length >= 30);
});

test('every case photo has a caption in both languages (alt text)', () => {
  for (const lang of ['en', 'bn']) {
    const items = JSON.parse(readFileSync(fileURLToPath(new URL(`../messages/${lang}.json`, import.meta.url)), 'utf8')).CompanyProfile.cases.items;
    for (const c of CASES) {
      const need = c.photos.filter(isCasePhoto).length;
      if (need > 0) assert.equal(items[c.key].captions?.length, need, `${lang} ${c.key}`);
    }
  }
});
