import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CASES, FEATURED_KEYS } from './company-profile-cases.ts';
import {
  casesFromApi,
  featuredFromApi,
  featuredPhotos,
  mergeHeroMedia,
  mergeHeroTexts,
  parseApiProjects,
  parseClients,
  pickFeatured,
  sectorCounts,
  staticCases,
  toCaseView
} from './company-profile-cms.ts';

const H1 = 'a'.repeat(32);
const H2 = 'b'.repeat(32);
const H3 = 'c'.repeat(32);
const P = '/api/v1/storefront/company-profile/projects';

const project = (over: Record<string, unknown> = {}) => ({
  key: 'p01',
  year: 2025,
  tech: 'siemens',
  sector: 'water',
  madeInBd: true,
  isFeatured: false,
  featuredOrder: null,
  titleEn: 'ETP SCADA',
  titleBn: null,
  summaryEn: 'Summary',
  summaryBn: null,
  clientEn: 'Client',
  clientBn: null,
  industryEn: 'Water',
  industryBn: null,
  technologyEn: 'Siemens S7',
  technologyBn: null,
  storyEn: 'Story',
  storyBn: null,
  didEn: 'Did',
  didBn: null,
  photos: [{ id: H1, captionEn: 'Cap one', captionBn: null, width: 2000, height: 1000, url: `${P}/photos/${H1}`, thumbUrl: `${P}/photos/${H1}/thumb` }],
  videoUrl: null,
  ...over
});

test('maps an API project to the view model with absolute media URLs', () => {
  const [c] = casesFromApi([project({ videoUrl: `${P}/videos/${H2}` })], 'en', 'http://api.test/');
  assert.equal(c!.key, 'p01');
  assert.equal(c!.number, '01');
  assert.equal(c!.title, 'ETP SCADA');
  assert.equal(c!.year, '2025');
  assert.equal(c!.yearNum, 2025);
  assert.equal(c!.tech, 'siemens');
  assert.equal(c!.sector, 'water');
  assert.equal(c!.video, `http://api.test${P}/videos/${H2}`);
  assert.equal(c!.cover.lg, `http://api.test${P}/photos/${H1}`);
  assert.equal(c!.cover.sm, `http://api.test${P}/photos/${H1}/thumb`);
  assert.equal(c!.cover.alt, 'Cap one');
  assert.equal(c!.photos.length, 1);
});

test('Bangla falls back to English field by field; captions fall back to the title', () => {
  const raw = [project({ titleBn: 'শিরোনাম', summaryBn: '  ', clientBn: 'গ্রাহক', photos: [{ id: H1, captionEn: null, captionBn: null, url: `${P}/photos/${H1}`, thumbUrl: `${P}/photos/${H1}/thumb` }] })];
  const [bn] = casesFromApi(raw, 'bn', '');
  assert.equal(bn!.title, 'শিরোনাম');
  assert.equal(bn!.summary, 'Summary');
  assert.equal(bn!.client, 'গ্রাহক');
  assert.equal(bn!.industry, 'Water');
  assert.equal(bn!.number, '০১');
  assert.equal(bn!.cover.alt, 'শিরোনাম');
  const [en] = casesFromApi(raw, 'en', '');
  assert.equal(en!.title, 'ETP SCADA');
  assert.equal(en!.cover.alt, 'ETP SCADA');
});

test('missing optional text becomes empty, no client, no year, no video', () => {
  const [c] = casesFromApi([project({ summaryEn: null, clientEn: null, industryEn: null, technologyEn: null, storyEn: null, didEn: null, year: null })], 'en', '');
  assert.equal(c!.summary, '');
  assert.equal(c!.client, undefined);
  assert.equal(c!.year, undefined);
  assert.equal(c!.video, undefined);
});

test('coerces unknown tech to other and unknown sector to null (other)', () => {
  const [a, b, c] = parseApiProjects([
    project({ key: 'a1', tech: 'abb', sector: 'mining' }),
    project({ key: 'a2', tech: 'omron', sector: null }),
    project({ key: 'a3', tech: 'schneider', sector: 'steel' })
  ]);
  assert.equal(a!.tech, 'other');
  assert.equal(a!.sector, null);
  assert.equal(b!.tech, 'omron');
  assert.equal(c!.tech, 'schneider');
  assert.equal(c!.sector, 'steel');
  assert.equal(toCaseView(a!, 0, 'en', '').sector, 'other');
});

test('drops malformed projects and keeps the rest in order', () => {
  const out = parseApiProjects([
    null,
    'x',
    [],
    project({ key: '' }),
    project({ key: 'bad key!' }),
    project({ key: 'no-title', titleEn: '  ' }),
    project({ key: 'no-photos', photos: [] }),
    project({ key: 'photos-not-array', photos: 'x' }),
    project({ key: 'ok1' }),
    project({ key: 'ok1' }),
    project({ key: 'ok2' })
  ]);
  assert.deepEqual(out.map((p) => p.key), ['ok1', 'ok2']);
  assert.deepEqual(parseApiProjects(undefined), []);
  assert.deepEqual(parseApiProjects({ data: [] }), []);
});

test('accepts only our own media paths', () => {
  const evil = [
    { id: H1, url: 'https://evil.test/x.jpg', thumbUrl: 'https://evil.test/x.jpg' },
    { id: H1, url: `${P}/photos/short`, thumbUrl: `${P}/photos/short` },
    { id: H1, url: `javascript:alert(1)`, thumbUrl: '' },
    { id: H1, url: `${P}/photos/${H1}/thumb`, thumbUrl: `${P}/photos/${H1}/thumb` }
  ];
  assert.deepEqual(parseApiProjects([project({ photos: evil })]), []);
  const [p] = parseApiProjects([
    project({
      photos: [...evil, { url: `${P}/photos/${H3}`, thumbUrl: 'https://evil.test/t.jpg' }],
      videoUrl: 'https://evil.test/v.mp4'
    })
  ]);
  assert.equal(p!.photos.length, 1);
  assert.equal(p!.photos[0]!.thumbUrl, `${P}/photos/${H3}`); // bad thumb falls back to the large photo
  assert.equal(p!.videoUrl, null);
});

test('year out of range or fractional is ignored', () => {
  assert.equal(parseApiProjects([project({ year: 1800 })])[0]!.year, null);
  assert.equal(parseApiProjects([project({ year: 2025.5 })])[0]!.year, null);
  assert.equal(parseApiProjects([project({ year: '2025' })])[0]!.year, null);
});

test('featured: flagged projects sorted by featuredOrder, unordered last, list order breaks ties', () => {
  const raw = [
    project({ key: 'a', isFeatured: true, featuredOrder: 3 }),
    project({ key: 'b', isFeatured: false, featuredOrder: 1 }),
    project({ key: 'c', isFeatured: true, featuredOrder: 1 }),
    project({ key: 'd', isFeatured: true, featuredOrder: null }),
    project({ key: 'e', isFeatured: true, featuredOrder: 1 })
  ];
  assert.deepEqual(featuredFromApi(raw), ['c', 'e', 'a', 'd']);
  assert.deepEqual(featuredFromApi([project()]), []);
  assert.deepEqual(featuredFromApi('nope'), []);
});

test('pickFeatured skips unknown keys; featuredPhotos puts the cover first', () => {
  const cases = casesFromApi([project({ key: 'a', photos: [
    { url: `${P}/photos/${H1}`, thumbUrl: `${P}/photos/${H1}/thumb` },
    { url: `${P}/photos/${H2}`, thumbUrl: `${P}/photos/${H2}/thumb` }
  ] })], 'en', '');
  assert.deepEqual(pickFeatured(cases, ['zz', 'a']).map((c) => c.key), ['a']);
  assert.deepEqual(featuredPhotos(cases[0]!).map((p) => p.key), [H1, H2]);
});

test('sector counts follow chip order and skip empty and other', () => {
  assert.deepEqual(sectorCounts([{ sector: 'steel' }, { sector: 'textile' }, { sector: 'steel' }, { sector: 'other' }]), [
    { key: 'textile', count: 1 },
    { key: 'steel', count: 2 }
  ]);
});

test('clients: trims, drops blanks, non-strings and repeats, keeps order', () => {
  assert.deepEqual(parseClients(['  Acme Ltd ', '', 5, null, 'acme ltd', 'Beta', 'x'.repeat(200)]), ['Acme Ltd', 'Beta']);
  assert.deepEqual(parseClients(undefined), []);
  assert.deepEqual(parseClients({}), []);
});

test('static fallback covers every built-in case with local media', () => {
  const caseText = Object.fromEntries(CASES.map((c) => [c.key, { story: `story ${c.key}`, did: `did ${c.key}`, title: `Title ${c.key}`, captions: ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8'] }]));
  const projects = Array.from({ length: 18 }, (_, i) => ({ title: `Project ${i}`, summary: 's', client: 'c', industry: 'i', technology: 't', techKey: 'delta' as const, madeInBd: true }));
  const cases = staticCases(projects, caseText, {}, 'en');
  assert.equal(cases.length, CASES.length);
  assert.equal(cases[0]!.title, 'Project 0');
  assert.equal(cases[0]!.tech, 'delta');
  assert.ok(cases[0]!.cover.lg.startsWith('/company-profile/'));
  assert.ok(cases[0]!.cover.lg.endsWith('.webp'));
  const p04 = cases.find((c) => c.key === 'p04')!;
  assert.equal(p04.video, '/company-profile/cases/loop/p04.mp4');
  assert.equal(p04.yearNum, 2026);
  assert.equal(cases.find((c) => c.key === 'n14')!.video, undefined);
  assert.equal(pickFeatured(cases, FEATURED_KEYS).length, FEATURED_KEYS.length);
  assert.equal(cases.at(-1)!.number, String(CASES.length));
});

const H = '/api/v1/storefront/company-profile/hero';
const BUILT_IN_TEXT = { eyebrow: 'E', tagline: 'T', lead: 'L', ctaProjects: 'P', ctaContact: 'C' };
const BUILT_IN_MEDIA = { poster: '/p.webp', mp4: '/v.mp4', webm: '/v.webm', narrow: { mp4: '/m.mp4', webm: '/m.webm' } };

test('hero texts: the API value for the page language, else the built-in text', () => {
  const raw = { eyebrowEn: ' Top ', eyebrowBn: 'শীর্ষ', taglineEn: '   ', taglineBn: null, leadEn: 'x'.repeat(401), ctaProjectsEn: 'Go' };
  assert.deepEqual(mergeHeroTexts(raw, 'en', BUILT_IN_TEXT), { eyebrow: 'Top', tagline: 'T', lead: 'L', ctaProjects: 'Go', ctaContact: 'C' });
  assert.deepEqual(mergeHeroTexts(raw, 'bn', BUILT_IN_TEXT), { eyebrow: 'শীর্ষ', tagline: 'T', lead: 'L', ctaProjects: 'P', ctaContact: 'C' });
  for (const bad of [null, undefined, 'x', 5, [], {}, { eyebrowEn: 3 }]) assert.deepEqual(mergeHeroTexts(bad, 'en', BUILT_IN_TEXT), BUILT_IN_TEXT);
});

test('hero media: nothing set keeps the built-in reel with its HUD', () => {
  for (const raw of [null, {}, { posterUrl: null, videoUrl: null, videoMobileUrl: null }, 'x']) {
    assert.deepEqual(mergeHeroMedia(raw, 'http://api', BUILT_IN_MEDIA), { ...BUILT_IN_MEDIA, builtInReel: true });
  }
});

test('hero media: only a poster keeps the built-in video', () => {
  const m = mergeHeroMedia({ posterUrl: `${H}/poster?v=2` }, 'http://api/', BUILT_IN_MEDIA);
  assert.equal(m.poster, `http://api${H}/poster?v=2`);
  assert.equal(m.mp4, '/v.mp4');
  assert.equal(m.webm, '/v.webm');
  assert.equal(m.builtInReel, true);
});

test('hero media: an uploaded video is MP4 only, no HUD tags, phone video optional', () => {
  const wide = mergeHeroMedia({ videoUrl: `${H}/video?v=3` }, 'http://api', BUILT_IN_MEDIA);
  assert.deepEqual(wide, { poster: '/p.webp', mp4: `http://api${H}/video?v=3`, narrow: undefined, builtInReel: false });
  const both = mergeHeroMedia({ posterUrl: `${H}/poster?v=1`, videoUrl: `${H}/video?v=3`, videoMobileUrl: `${H}/video-mobile?v=4` }, 'http://api', BUILT_IN_MEDIA);
  assert.equal(both.narrow?.mp4, `http://api${H}/video-mobile?v=4`);
  assert.equal(both.narrow?.webm, undefined);
  assert.equal(both.poster, `http://api${H}/poster?v=1`);
  assert.equal(both.builtInReel, false);
});

test('hero media: URLs that are not our hero routes are ignored', () => {
  const m = mergeHeroMedia({ posterUrl: 'https://evil.example/p.jpg', videoUrl: `${H}/poster?v=1`, videoMobileUrl: `${H}/video-mobile?v=x` }, 'http://api', BUILT_IN_MEDIA);
  assert.deepEqual(m, { ...BUILT_IN_MEDIA, builtInReel: true });
  // a phone video alone does nothing: it needs the wide video
  assert.equal(mergeHeroMedia({ videoMobileUrl: `${H}/video-mobile?v=1` }, 'http://api', BUILT_IN_MEDIA).builtInReel, true);
});
