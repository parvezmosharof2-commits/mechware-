import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { applyNonceCsp, securityHeaders, scadaDemoOrigin, defaultCspOptions } = require('../security-headers.js');

const policy = (options) => {
  const csp = applyNonceCsp(new Headers(), { apiBaseUrl: 'https://api.mechware.com.bd', isDev: false, ...options });
  return Object.fromEntries(csp.split('; ').map((d) => { const [name, ...rest] = d.split(' '); return [name, rest]; }));
};

test('without a Google client id nothing of Google is allowed and frames are off', () => {
  const p = policy({ googleSignIn: false });
  assert.doesNotMatch(Object.values(p).flat().join(' '), /google/);
  assert.deepEqual(p['frame-src'], ["'none'"]);
  const coop = securityHeaders({ googleSignIn: false }).find((h) => h.key === 'Cross-Origin-Opener-Policy');
  assert.equal(coop.value, 'same-origin');
});

test('with Google sign-in only the GIS paths are added, each to the one directive that needs it', () => {
  const p = policy({ googleSignIn: true });
  const googleIn = (directive) => p[directive].filter((s) => s.includes('google'));
  assert.deepEqual(googleIn('script-src'), ['https://accounts.google.com/gsi/client']);
  assert.deepEqual(googleIn('style-src'), ['https://accounts.google.com/gsi/style']);
  assert.deepEqual(googleIn('frame-src'), ['https://accounts.google.com/gsi/']);
  assert.deepEqual(googleIn('connect-src'), ['https://accounts.google.com/gsi/']);
  for (const d of ['default-src', 'img-src', 'font-src', 'form-action', 'frame-ancestors', 'object-src', 'base-uri']) {
    assert.deepEqual(googleIn(d), [], d);
  }
  // No bare origin: nothing else on accounts.google.com may be framed, fetched or run.
  assert.doesNotMatch(Object.values(p).flat().join(' '), /https:\/\/accounts\.google\.com(?!\/gsi\/)/);
});

test('Google sign-in keeps scripts strict: nonce + strict-dynamic, no unsafe-inline, frames of this site still refused', () => {
  const p = policy({ googleSignIn: true });
  assert.ok(p['script-src'].includes("'strict-dynamic'"));
  assert.ok(p['script-src'].some((s) => /^'nonce-[A-Za-z0-9+/=_-]{16,}'$/.test(s)));
  assert.ok(!p['script-src'].includes("'unsafe-inline'"));
  assert.ok(!p['script-src'].includes("'unsafe-eval'"));
  assert.deepEqual(p['frame-ancestors'], ["'none'"]);
  const coop = securityHeaders({ googleSignIn: true }).find((h) => h.key === 'Cross-Origin-Opener-Policy');
  assert.equal(coop.value, 'same-origin-allow-popups', 'the Google popup must be able to answer');
});

test('product pictures from the API load: its origin is in img-src even over http (dev, local tests)', () => {
  assert.ok(policy({})['img-src'].includes('https://api.mechware.com.bd'));
  const dev = policy({ apiBaseUrl: 'http://localhost:5000' });
  assert.ok(dev['img-src'].includes('http://localhost:5000'));
  assert.ok(!dev['img-src'].includes('http:'), 'no blanket http:');
});

test('company profile videos from the API load: its origin is in media-src', () => {
  assert.ok(policy({})['media-src'].includes('https://api.mechware.com.bd'));
  assert.ok(!policy({})['media-src'].includes('https:'));
});

test('the live SCADA demo origin is the only extra frame, and only when it is safe', () => {
  assert.deepEqual(policy({ frameOrigins: ['https://scada-demo.mechware.com.bd'] })['frame-src'], ['https://scada-demo.mechware.com.bd']);
  assert.deepEqual(policy({ frameOrigins: [] })['frame-src'], ["'none'"]);
  assert.deepEqual(policy({ googleSignIn: true, frameOrigins: ['https://scada-demo.mechware.com.bd'] })['frame-src'], ['https://accounts.google.com/gsi/', 'https://scada-demo.mechware.com.bd']);
  // Framing the demo never lets anyone frame us.
  assert.deepEqual(policy({ frameOrigins: ['https://scada-demo.mechware.com.bd'] })['frame-ancestors'], ["'none'"]);

  assert.equal(scadaDemoOrigin('https://abc-def.trycloudflare.com/', false), 'https://abc-def.trycloudflare.com');
  assert.equal(scadaDemoOrigin(' https://scada-demo.mechware.com.bd/home?x=1 ', false), 'https://scada-demo.mechware.com.bd');
  assert.equal(scadaDemoOrigin('http://scada-demo.mechware.com.bd', false), null, 'no plain http in production');
  assert.equal(scadaDemoOrigin('http://localhost:5200', false), null, 'no localhost in production');
  assert.equal(scadaDemoOrigin('http://localhost:5200', true), 'http://localhost:5200');
  assert.equal(scadaDemoOrigin('http://10.0.0.5:5200', true), null);
  assert.equal(scadaDemoOrigin('https://user:pw@scada.example.com', false), null);
  assert.equal(scadaDemoOrigin('javascript:alert(1)', true), null);
  assert.equal(scadaDemoOrigin('not a url', true), null);
  assert.equal(scadaDemoOrigin('', true), null);
  assert.equal(scadaDemoOrigin(undefined, true), null);
});

test('the console never frames the SCADA demo (only the web app asks for it)', () => {
  const saved = process.env.SCADA_DEMO_URL;
  process.env.SCADA_DEMO_URL = 'https://scada-demo.mechware.com.bd';
  try {
    assert.deepEqual(defaultCspOptions().frameOrigins, []);
    assert.deepEqual(defaultCspOptions({ withScadaDemo: true }).frameOrigins, ['https://scada-demo.mechware.com.bd']);
  } finally {
    if (saved === undefined) delete process.env.SCADA_DEMO_URL;
    else process.env.SCADA_DEMO_URL = saved;
  }
});
