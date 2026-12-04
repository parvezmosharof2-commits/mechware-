import test from 'node:test';
import assert from 'node:assert/strict';
import { createCompanyProfilePhotosApi, createPublicCompanyProfileApi } from '../src/company-profile.ts';
import { MAX_PROFILE_PHOTOS, profilePhotoErrorText, validateProfilePhoto } from '../src/company-profile-model.ts';

const MB = 1024 * 1024;
const err = (over: Partial<Parameters<typeof profilePhotoErrorText>[0]>) => ({ status: 400, code: null, message: '', fields: {}, ...over });

test('upload form: type, size, description and the 60 photo limit', () => {
  assert.equal(validateProfilePhoto('a.JPG', 1000, 'A panel', ''), null);
  assert.equal(validateProfilePhoto('a.gif', 1000, 'x', ''), 'Choose a JPG, PNG or WebP photo.');
  assert.equal(validateProfilePhoto('a.png', 0, 'x', ''), 'The file is empty.');
  assert.match(validateProfilePhoto('a.png', 5 * MB + 1, 'x', '')!, /limit is 5 MB/);
  assert.match(validateProfilePhoto('a.png', 100, '  ', '')!, /English/);
  assert.match(validateProfilePhoto('a.png', 100, 'x'.repeat(201), '')!, /under 200/);
  assert.match(validateProfilePhoto('a.png', 100, 'x', 'y'.repeat(201))!, /under 200/);
  assert.match(validateProfilePhoto('a.png', 100, 'x', '', MAX_PROFILE_PHOTOS)!, /up to 60/);
});

test('error codes map to plain words', () => {
  assert.match(profilePhotoErrorText(err({ status: 409, code: 'IMAGE_EXISTS' })), /already/);
  assert.match(profilePhotoErrorText(err({ status: 503, code: 'SCAN_UNAVAILABLE' })), /viruses/);
  assert.equal(profilePhotoErrorText(err({ fields: { file: 'Bad file' } })), 'Bad file');
  assert.match(profilePhotoErrorText(err({ status: 400, message: 'Limit of 60 reached' })), /60/);
  assert.match(profilePhotoErrorText(err({ status: 403 })), /role/);
  assert.match(profilePhotoErrorText(err({ status: null })), /reach the server/);
});

test('admin and public calls use the right routes and unwrap data', async () => {
  const calls: { path: string; init?: RequestInit }[] = [];
  const client = {
    fetch: async (path: string, init?: RequestInit) => { calls.push({ path, init }); return { data: [] }; },
    upload: async (path: string, form: FormData) => { calls.push({ path, init: { body: form } }); return { data: { id: 'x' } }; },
    fetchBytes: async (path: string) => { calls.push({ path }); return new ArrayBuffer(0); }
  } as never;
  const api = createCompanyProfilePhotosApi(client);
  await api.list();
  await api.reorder(['a', 'b']);
  await api.setAlt('a b', ' En ', '  ');
  await api.remove('a');
  await api.previewBytes('a');
  const form = (await api.upload(new File(['x'], 'a.png'), ' En ', ' Bn ', undefined), calls.at(-1)!.init!.body as FormData);
  assert.equal(form.get('altEn'), 'En');
  assert.equal(form.get('altBn'), 'Bn');
  assert.deepEqual(calls.slice(0, 5).map((c) => c.path), [
    '/api/v1/admin/company-profile/photos',
    '/api/v1/admin/company-profile/photos/order',
    '/api/v1/admin/company-profile/photos/a%20b/alt',
    '/api/v1/admin/company-profile/photos/a',
    '/api/v1/admin/company-profile/photos/a/file?thumb=true'
  ]);
  assert.equal(calls[1]!.init!.body, JSON.stringify({ order: ['a', 'b'] }));
  assert.equal(calls[2]!.init!.body, JSON.stringify({ altEn: 'En', altBn: null }));
  assert.equal(calls[3]!.init!.method, 'DELETE');
  assert.deepEqual(await createPublicCompanyProfileApi(client).photos(), []);
  assert.equal(calls.at(-1)!.path, '/api/v1/storefront/company-profile/photos');
});
