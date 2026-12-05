import test from 'node:test';
import assert from 'node:assert/strict';
import { createCompanyProfileHeroApi } from '../src/company-profile-hero.ts';
import {
  HERO_TEXT_ROWS, heroErrorText, heroToForm, validateHeroPoster, validateHeroTexts, validateHeroVideo
} from '../src/company-profile-hero-model.ts';

const MB = 1024 * 1024;
const err = (over: Partial<Parameters<typeof heroErrorText>[0]>) => ({ status: 400, code: null, message: '', fields: {}, ...over });

test('hero texts: blank goes as null, trimmed, limits per row', () => {
  const form = heroToForm(null);
  assert.equal(Object.keys(form).length, 10);
  const empty = validateHeroTexts(form);
  assert.deepEqual(empty.errors, {});
  assert.ok(Object.values(empty.input!).every((v) => v === null));
  const ok = validateHeroTexts({ ...form, taglineEn: '  Hello  ', leadBn: 'x'.repeat(400) });
  assert.equal(ok.input!.taglineEn, 'Hello');
  assert.equal(ok.input!.leadBn!.length, 400);
  const bad = validateHeroTexts({ ...form, eyebrowEn: 'x'.repeat(121), leadEn: 'x'.repeat(401), ctaContactBn: 'x'.repeat(41), ctaProjectsEn: 'x'.repeat(41), taglineBn: 'x'.repeat(121) });
  assert.deepEqual(Object.keys(bad.errors).sort(), ['ctaContactBn', 'ctaProjectsEn', 'eyebrowEn', 'leadEn', 'taglineBn']);
  assert.equal(bad.input, null);
  assert.match(bad.errors.eyebrowEn!, /under 120/);
  assert.deepEqual(HERO_TEXT_ROWS.map((r) => r.max), [120, 120, 400, 40, 40]);
});

test('hero form takes saved values', () => {
  const f = heroToForm({ eyebrowEn: 'A', eyebrowBn: null } as never);
  assert.equal(f.eyebrowEn, 'A');
  assert.equal(f.eyebrowBn, '');
});

test('hero files: type and size', () => {
  assert.equal(validateHeroPoster('a.JPG', 100), null);
  assert.equal(validateHeroPoster('a.webp', 5 * MB), null);
  assert.match(validateHeroPoster('a.gif', 100)!, /JPG, PNG or WebP/);
  assert.equal(validateHeroPoster('a.png', 0), 'The file is empty.');
  assert.match(validateHeroPoster('a.png', 5 * MB + 1)!, /limit is 5 MB/);
  assert.equal(validateHeroVideo('a.MP4', 25 * MB, 'video'), null);
  assert.match(validateHeroVideo('a.mov', 100, 'video')!, /MP4/);
  assert.match(validateHeroVideo('a.mp4', 25 * MB + 1, 'video')!, /limit is 25 MB/);
  assert.equal(validateHeroVideo('a.mp4', 10 * MB, 'videoMobile'), null);
  assert.match(validateHeroVideo('a.mp4', 10 * MB + 1, 'videoMobile')!, /limit is 10 MB/);
  assert.equal(validateHeroVideo('a.mp4', 0, 'video'), 'The file is empty.');
});

test('hero errors in plain words', () => {
  assert.match(heroErrorText(err({ status: 503, code: 'SCAN_UNAVAILABLE' })), /virus scanner is not running/);
  assert.match(heroErrorText(err({ status: 413, code: 'FILE_TOO_LARGE' }), 25), /limit is 25 MB/);
  assert.equal(heroErrorText(err({ fields: { eyebrowEn: 'Too long' } })), 'Too long');
  assert.match(heroErrorText(err({ status: 403 })), /role/);
  assert.match(heroErrorText(err({ status: null })), /reach the server/);
  assert.match(heroErrorText(err({ status: 500 })), /server/);
});

test('hero calls use the right routes and methods', async () => {
  const calls: { path: string; init?: RequestInit; method?: string }[] = [];
  const client = {
    fetch: async (path: string, init?: RequestInit) => { calls.push({ path, init }); return { data: { version: 1 } }; },
    upload: async (path: string, form: FormData, _p: unknown, method?: string) => { calls.push({ path, init: { body: form }, method }); return { data: { version: 2 } }; }
  } as never;
  const api = createCompanyProfileHeroApi(client);
  assert.deepEqual(await api.get(), { version: 1 });
  await api.setTexts({ eyebrowEn: null } as never);
  await api.removePoster();
  await api.removeVideo();
  await api.removeVideoMobile();
  assert.deepEqual(await api.setPoster(new File(['x'], 'a.png')), { version: 2 });
  await api.setVideo(new File(['x'], 'a.mp4'));
  await api.setVideoMobile(new File(['x'], 'a.mp4'));
  const b = '/api/v1/admin/company-profile/hero';
  assert.deepEqual(calls.map((c) => c.path), [b, `${b}/texts`, `${b}/poster`, `${b}/video`, `${b}/video-mobile`, `${b}/poster`, `${b}/video`, `${b}/video-mobile`]);
  assert.equal(calls[1]!.init!.method, 'PUT');
  assert.equal(calls[2]!.init!.method, 'DELETE');
  assert.deepEqual(calls.slice(5).map((c) => c.method), ['PUT', 'PUT', 'PUT']);
  assert.ok((calls[5]!.init!.body as FormData).get('file'));
});
