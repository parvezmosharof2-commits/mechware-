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

test('project form: required English, limits, key, year', async () => {
  const { projectToForm, validateProject, validateProjectVideo, validateClientName, projectErrorText, clientErrorText } = await import('../src/company-profile-model.ts');
  const form = projectToForm(null);
  const bad = validateProject(form, true);
  assert.equal(bad.input, null);
  assert.ok(bad.errors.key && bad.errors.titleEn && bad.errors.storyEn && !bad.errors.clientEn);
  for (const k of ['titleEn', 'summaryEn', 'industryEn', 'technologyEn', 'storyEn', 'didEn'] as const) form.texts[k] = 'x';
  form.key = 'pharma-line'; form.year = '2024'; form.texts.clientEn = '  ';
  const ok = validateProject(form, true);
  assert.equal(ok.input?.clientEn, null);
  assert.equal(ok.input?.year, 2024);
  assert.equal(ok.input?.sector, null);
  form.year = '1999'; form.texts.titleBn = 'y'.repeat(121);
  const e = validateProject(form, false).errors;
  assert.ok(e.year && e.titleBn && !e.key);
  assert.equal(validateProjectVideo('a.mov', 5), 'Choose an MP4 video.');
  assert.match(validateProjectVideo('a.mp4', 13 * MB)!, /12 MB/);
  assert.equal(validateProjectVideo('a.MP4', 5 * MB), null);
  assert.match(validateClientName(' acme ', ['ACME'])!, /already/);
  assert.equal(validateClientName('x'.repeat(101))?.includes('100'), true);
  assert.match(projectErrorText(err({ status: 409, code: 'PROJECT_KEY_EXISTS' })), /key/);
  assert.match(clientErrorText(err({ status: 409, code: 'CLIENT_EXISTS' })), /already/);
});

test('projects and clients calls use the right routes', async () => {
  const { createCompanyProfileProjectsApi, createCompanyProfileClientsApi } = await import('../src/company-profile.ts');
  const calls: { path: string; init?: RequestInit }[] = [];
  const client = {
    fetch: async (path: string, init?: RequestInit) => { calls.push({ path, init }); return { data: [] }; },
    upload: async (path: string, form: FormData) => { calls.push({ path, init: { body: form } }); return { data: {} }; },
    fetchBytes: async (path: string) => { calls.push({ path }); return new ArrayBuffer(0); }
  } as never;
  const p = createCompanyProfileProjectsApi(client);
  await p.setFeatured(['a']); await p.reorderPhotos('p', ['x']); await p.setCaption('p', 'x', ' E ', ' ');
  await p.setVideo('p', new File(['x'], 'a.mp4')); await p.removeVideo('p'); await p.videoBytes('p'); await p.photoBytes('p', 'x');
  await p.uploadPhoto('p', new File(['x'], 'a.png'), ' C ', '');
  const c = createCompanyProfileClientsApi(client);
  await c.create(' Acme ', true); await c.reorder(['a']);
  assert.deepEqual(calls.map((x) => `${x.init?.method ?? ''} ${x.path}`.trim()), [
    'PUT /api/v1/admin/company-profile/projects/featured',
    'PUT /api/v1/admin/company-profile/projects/p/photos/order',
    'PUT /api/v1/admin/company-profile/projects/p/photos/x/caption',
    'PUT /api/v1/admin/company-profile/projects/p/video',
    'DELETE /api/v1/admin/company-profile/projects/p/video',
    '/api/v1/admin/company-profile/projects/p/video/file',
    '/api/v1/admin/company-profile/projects/p/photos/x/file?thumb=true',
    '/api/v1/admin/company-profile/projects/p/photos',
    'POST /api/v1/admin/company-profile/clients',
    'PUT /api/v1/admin/company-profile/clients/order'
  ]);
  assert.equal(calls[2]!.init!.body, JSON.stringify({ captionEn: 'E', captionBn: null }));
  assert.equal(calls[8]!.init!.body, JSON.stringify({ name: 'Acme', isPublished: true }));
});
