#!/usr/bin/env node
/**
 * One-time import of the static company profile into the CMS, through the admin API (permission content.manage), so staff
 * can edit or delete every project, photo, video and client name from the console afterwards.
 *
 *   MW_API=http://localhost:5000 MW_EMAIL=<staff email> MW_PASSWORD=<password> MW_TOTP_SECRET=<base32> \
 *     node scripts/import-company-profile.mjs [--dry-run]
 *   (MW_TOTP_CODE=<6 digits> instead of MW_TOTP_SECRET works too; MW_TOKEN=<access token> skips the sign-in.)
 *
 * Source: frontend/apps/web/src/lib/company-profile-cases.ts (CASES, FEATURED_KEYS), company-profile.ts (COMPANIES), the
 * CompanyProfile messages in en.json / bn.json and the files in frontend/apps/web/public/company-profile.
 * Safe to run again: a project whose key already exists and a client whose name already exists are skipped.
 */
import { createHmac } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(ROOT, 'frontend', 'apps', 'web');
const PUBLIC = join(WEB, 'public');
const API = (process.env.MW_API ?? 'http://localhost:5000').replace(/\/$/, '');
const DRY = process.argv.includes('--dry-run');

const lib = (name) => import(pathToFileURL(join(WEB, 'src', 'lib', name)).href);
const { CASES, FEATURED_KEYS, captionIndex, caseSrc, caseVideoSrc, isCasePhoto, sectorOf } = await lib('company-profile-cases.ts');
const { COMPANIES } = await lib('company-profile.ts');
const msg = (loc) => JSON.parse(readFileSync(join(WEB, 'src', 'messages', `${loc}.json`), 'utf8')).CompanyProfile;
const EN = msg('en');
const BN = msg('bn');

// ---------- sign-in
function base32(s) {
  const a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of s.replace(/=+$/, '').toUpperCase()) bits += a.indexOf(c).toString(2).padStart(5, '0');
  const out = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}
function totp(secret, now = Date.now()) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 30000)));
  const h = createHmac('sha1', base32(secret)).update(counter).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
async function signIn() {
  if (process.env.MW_TOKEN) return process.env.MW_TOKEN;
  const { MW_EMAIL, MW_PASSWORD, MW_TOTP_SECRET, MW_TOTP_CODE } = process.env;
  if (!MW_EMAIL || !MW_PASSWORD) throw new Error('Set MW_EMAIL and MW_PASSWORD (and MW_TOTP_SECRET or MW_TOTP_CODE), or MW_TOKEN.');
  const codes = MW_TOTP_CODE ? [MW_TOTP_CODE] : MW_TOTP_SECRET ? [0, -30000, 30000].map((d) => totp(MW_TOTP_SECRET, Date.now() + d)) : [undefined];
  for (const totpCode of codes) {
    const r = await fetch(`${API}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier: MW_EMAIL, password: MW_PASSWORD, totpCode })
    });
    const token = (await r.json().catch(() => ({}))).data?.accessToken;
    if (token) return token;
  }
  throw new Error('Sign-in failed: check the email, password and authenticator code.');
}

// ---------- API helpers
let TOKEN = '';
async function call(method, path, body) {
  const init = { method, headers: { authorization: `Bearer ${TOKEN}` } };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.headers['content-type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const r = await fetch(`${API}${path}`, init);
  const json = await r.json().catch(() => null);
  return { status: r.status, json };
}
const fail = (what, res) => `${what}: HTTP ${res.status} ${JSON.stringify(res.json?.error ?? res.json ?? '').slice(0, 300)}`;
const fileForm = (path, type, name, fields = {}) => {
  const fd = new FormData();
  fd.append('file', new Blob([readFileSync(path)], { type }), name);
  for (const [k, v] of Object.entries(fields)) if (v) fd.append(k, v);
  return fd;
};
const trim = (s, n) => (typeof s === 'string' && s.trim() ? s.trim().slice(0, n) : null);

// ---------- build one project from the static data
function projectOf(c) {
  const base = c.project !== undefined ? EN.projects.items[c.project] : undefined;
  const baseBn = c.project !== undefined ? BN.projects.items[c.project] : undefined;
  const txt = EN.cases.items[c.key] ?? {};
  const txtBn = BN.cases.items[c.key] ?? {};
  const sector = sectorOf(c);
  const body = {
    key: c.key,
    isPublished: true,
    year: c.year ?? null,
    tech: base?.techKey ?? c.tech ?? 'other',
    sector: sector === 'other' ? null : sector,
    madeInBd: base?.madeInBd ?? false,
    titleEn: trim(base?.title ?? txt.title ?? c.key, 120),
    titleBn: trim(baseBn?.title ?? txtBn.title, 120),
    summaryEn: trim(base?.summary ?? txt.summary, 300),
    summaryBn: trim(baseBn?.summary ?? txtBn.summary, 300),
    clientEn: trim(base?.client ?? txt.client, 150),
    clientBn: trim(baseBn?.client ?? txtBn.client, 150),
    industryEn: trim(base?.industry ?? txt.industry, 80),
    industryBn: trim(baseBn?.industry ?? txtBn.industry, 80),
    technologyEn: trim(base?.technology ?? txt.technology, 120),
    technologyBn: trim(baseBn?.technology ?? txtBn.technology, 120),
    storyEn: trim(txt.story, 1500),
    storyBn: trim(txtBn.story, 1500),
    didEn: trim(txt.did, 1500),
    didBn: trim(txtBn.did, 1500)
  };
  const photos = c.photos.map((id) => {
    const i = isCasePhoto(id) ? captionIndex(c, id) : -1;
    const en = (i >= 0 ? txt.captions?.[i] : EN.media.alt[id]) ?? body.titleEn;
    const bn = (i >= 0 ? txtBn.captions?.[i] : BN.media.alt[id]) ?? null;
    return { id, file: join(PUBLIC, caseSrc(id, 'lg')), captionEn: trim(en, 200), captionBn: trim(bn, 200) };
  });
  const video = c.video ? join(PUBLIC, caseVideoSrc(c.key)) : null;
  return { body, photos, video };
}

// ---------- run
const problems = [];
const plan = CASES.map(projectOf);
for (const p of plan) {
  for (const ph of p.photos) if (!existsSync(ph.file)) problems.push(`${p.body.key}: missing photo file ${ph.file}`);
  if (p.video && !existsSync(p.video)) problems.push(`${p.body.key}: missing video file ${p.video}`);
}
console.log(`${plan.length} projects, ${plan.reduce((n, p) => n + p.photos.length, 0)} photos, ${plan.filter((p) => p.video).length} videos, ` +
  `${FEATURED_KEYS.length} featured, ${COMPANIES.length} clients; target ${API}${DRY ? ' (dry run)' : ''}`);
if (problems.length) {
  problems.forEach((x) => console.error(x));
  process.exit(1);
}
if (DRY) process.exit(0);

TOKEN = await signIn();
const existing = await call('GET', '/api/v1/admin/company-profile/projects');
if (existing.status !== 200) throw new Error(fail('list projects', existing));
const idByKey = new Map(existing.json.data.map((p) => [p.key, p.id]));

for (const p of plan) {
  const key = p.body.key;
  if (idByKey.has(key)) {
    console.log(`skip ${key} (already there)`);
    continue;
  }
  const made = await call('POST', '/api/v1/admin/company-profile/projects', p.body);
  if (made.status !== 201) {
    problems.push(fail(`create ${key}`, made));
    continue;
  }
  const id = made.json.data.id;
  idByKey.set(key, id);
  for (const ph of p.photos) {
    const up = await call('POST', `/api/v1/admin/company-profile/projects/${id}/photos`,
      fileForm(ph.file, 'image/webp', `${ph.id}.webp`, { captionEn: ph.captionEn, captionBn: ph.captionBn }));
    if (up.status !== 201) problems.push(fail(`${key} photo ${ph.id}`, up));
  }
  if (p.video) {
    const v = await call('PUT', `/api/v1/admin/company-profile/projects/${id}/video`, fileForm(p.video, 'video/mp4', `${key}.mp4`));
    if (v.status !== 200 && v.status !== 201) problems.push(fail(`${key} video`, v));
  }
  console.log(`added ${key}: ${p.photos.length} photo(s)${p.video ? ' + video' : ''}`);
}

const featured = FEATURED_KEYS.map((k) => idByKey.get(k)).filter(Boolean);
const f = await call('PUT', '/api/v1/admin/company-profile/projects/featured', { order: featured });
if (f.status !== 200) problems.push(fail('featured order', f));
else console.log(`featured: ${FEATURED_KEYS.join(', ')}`);

const clients = await call('GET', '/api/v1/admin/company-profile/clients');
const have = new Set((clients.json?.data ?? []).map((c) => c.name.toLowerCase()));
for (const name of COMPANIES) {
  if (have.has(name.toLowerCase())) continue;
  const r = await call('POST', '/api/v1/admin/company-profile/clients', { name, isPublished: true });
  if (r.status !== 201) problems.push(fail(`client ${name}`, r));
}
console.log(`clients: ${COMPANIES.length} in the list`);

if (problems.length) {
  console.error(`\n${problems.length} problem(s):`);
  problems.forEach((x) => console.error('  ' + x));
  process.exit(1);
}
console.log('\nDone. Everything is now editable in the console under Company profile.');
