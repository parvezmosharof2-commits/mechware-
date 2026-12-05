import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

export const WEB = process.env.E2E_WEB_URL ?? 'http://localhost:3000';
export const CONSOLE = process.env.E2E_CONSOLE_URL ?? 'http://localhost:3001';
export const API = process.env.E2E_API_URL ?? 'http://localhost:5000';
export const SHOTS = process.env.E2E_SHOTS_DIR ?? 'shots';

/** Development seed accounts of the in-memory identity store (see IdentityService). */
export const USERS = {
  buyer: { email: 'buyer@mechware.com.bd', password: 'BuyerPass#2026!' },
  sellerAlpha: { email: 'seller.alpha@mechware.com.bd', password: 'SellerAlpha#2026!' },
  sellerBeta: { email: 'seller.beta@mechware.com.bd', password: 'SellerBeta#2026!' },
  admin: { email: 'admin@mechware.com.bd', password: 'MechAdmin#2026!', totpSecret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP' }
};

export function launch() {
  mkdirSync(SHOTS, { recursive: true });
  // PW_CHROMIUM_PATH is only for machines whose browser was installed outside Playwright's own cache.
  return chromium.launch({ executablePath: process.env.PW_CHROMIUM_PATH || undefined });
}

export function reporter() {
  const results = [];
  return {
    check(name, ok, extra = '') {
      results.push(ok);
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  -> ' + extra : ''}`);
    },
    finish() {
      const failed = results.filter((r) => !r).length;
      console.log(`\n${results.length - failed}/${results.length} passed`);
      return failed === 0;
    }
  };
}

/** A unique, valid 13-digit BIN per call. */
export function uniqueBin() {
  return String(Date.now()).padStart(13, '0').slice(-13);
}

function base32Decode(s) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of s.replace(/=+$/, '')) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

/** RFC 6238 code (SHA-1, 6 digits, 30 s step). */
export async function totp(secret, now = Date.now()) {
  const { createHmac } = await import('node:crypto');
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 1000 / 30)));
  const h = createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, '0');
}

export async function apiLogin(user) {
  // Right after a database reset the API can answer a login with a transient 5xx for a few seconds: retry before giving up.
  let last = null;
  for (let attempt = 0; attempt < 6; attempt++) {
    const r = await fetch(`${API}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier: user.email, password: user.password })
    });
    last = { status: r.status, body: await r.json().catch(() => ({})) };
    if (last.body?.data?.accessToken) return last.body.data.accessToken;
    await new Promise((res) => setTimeout(res, 3000));
  }
  throw new Error(`API login for ${user.email} failed: ${last.status} ${JSON.stringify(last.body).slice(0, 200)}`);
}

export async function apiCall(token, method, path, body) {
  const r = await fetch(`${API}${path}`, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: r.status, json: await r.json().catch(() => ({})) };
}

/**
 * Threat model M5: the page's CSP carries a fresh nonce, every script in the server-rendered HTML carries that same nonce,
 * 'unsafe-inline' is not allowed for scripts, attacker HTML (an inline event handler) does not run, and a public file
 * gets the policy too. Uses its own page, because the blocked probe logs a CSP error that the caller's "no console
 * errors" check must not see.
 */
export async function cspProbe(browser, url, assetPath = '/favicon.ico') {
  const page = await browser.newPage();
  // The HTML exactly as served, with the header that came with it.
  const raw = await page.request.get(url);
  const csp = raw.headers()['content-security-policy'] ?? '';
  const nonce = (csp.match(/'nonce-([^']+)'/) ?? [])[1] ?? '';
  const tags = (await raw.text()).match(/<script\b[^>]*>/gi) ?? [];
  const nonced = nonce.length >= 16 && tags.length > 0 && tags.every((t) => t.includes(`nonce="${nonce}"`));

  await page.goto(url, { waitUntil: 'networkidle', timeout: 120000 });
  // The blocked handler must also be reported to the app's own endpoint, which accepts it with 204.
  const report = page.waitForResponse((r) => r.url().endsWith('/api/csp-report') && r.request().method() === 'POST', { timeout: 15000 })
    .then((r) => r.status(), () => 0);
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<img src="x:" onerror="window.__xss=1">'));
  await page.waitForTimeout(300);
  const reportStatus = await report;
  const injectedRan = await page.evaluate(() => window.__xss === 1);
  const again = (await page.request.get(url)).headers()['content-security-policy'] ?? '';
  const asset = (await page.request.get(new URL(assetPath, url).href)).headers()['content-security-policy'] ?? '';
  await page.close();
  return {
    nonced,
    noUnsafeInlineScripts: !/script-src[^;]*'unsafe-inline'/.test(csp),
    injectedBlocked: !injectedRan,
    freshPerRequest: again !== '' && again !== csp,
    assetCovered: /frame-ancestors 'none'/.test(asset),
    reported: reportStatus === 204
  };
}
