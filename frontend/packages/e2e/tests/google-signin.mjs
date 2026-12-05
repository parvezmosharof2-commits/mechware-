// A1 "Sign in with Google" on the full-page sign-in (/auth/login), EN and BN, each at 1280 px and 360 px.
// Real Google cannot be reached from a test: Google's script (accounts.google.com/gsi/client) is replaced by a STUB through
// page.route, whose fake google.accounts.id renders a button that hands the page a FAKE credential. POST /api/v1/auth/google
// is MOCKED too (success, GOOGLE_ACCOUNT_MISMATCH, network failure), so no database and no real Google account is involved.
// What this proves: the script loads only on the sign-in screen, the CSP lets it in, the credential goes once and only to
// the configured API and is not stored, the session starts like a password login, failures show plain EN/BN text, axe 0.
// What it cannot prove: Google's real popup, its real button iframe, or the API's verification of a real token.
//
// Needs the web app built with NEXT_PUBLIC_GOOGLE_CLIENT_ID=<any fake id> (E2E_WEB_URL, default http://localhost:3000) and
// NEXT_PUBLIC_API_BASE_URL=E2E_API_URL. Optional E2E_UNCONFIGURED_WEB_URL: a web app built WITHOUT a client id, where the
// button must stay disabled ("Not configured") and no Google script may load. Set E2E_GOOGLE=1 to run.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { API, WEB, launch } from './lib.mjs';
import { axeCheck, noOverflow, r } from './returns-lib.mjs';
import { GOOGLE_TEXT } from '../../../apps/web/src/lib/google-signin.ts';

if (process.env.E2E_GOOGLE !== '1') {
  console.log('SKIP  google-signin E2E (set E2E_GOOGLE=1 to run it)');
  process.exit(0);
}

const here = dirname(fileURLToPath(import.meta.url));
const MSG = {
  en: JSON.parse(readFileSync(resolve(here, '../../../apps/web/src/messages/en.json'), 'utf8')),
  bn: JSON.parse(readFileSync(resolve(here, '../../../apps/web/src/messages/bn.json'), 'utf8'))
};
const GSI = 'https://accounts.google.com/gsi/client**';
const FAKE_CREDENTIAL = 'fakeheader.fakepayload-e2e.fakesignature';
const FAKE_USER = { id: '00000000-0000-0000-0000-0000000000e2', email: 'google.e2e@example.com', phone: null, fullName: 'Google E2E Buyer', roles: ['buyer'], permissions: [], locale: 'en', twoFactorEnabled: false, sellerId: null };

// STUB of Google Identity Services: the same two calls the page makes, a plain button, and a fake credential on click.
const GSI_STUB = `
window.google = { accounts: { id: {
  initialize: function (o) { window.__gsi = { init: o, renders: [] }; },
  renderButton: function (el, o) {
    window.__gsi.renders.push(o);
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = o.locale === 'bn' ? 'Google দিয়ে সাইন ইন' : 'Sign in with Google';
    b.setAttribute('data-fake-gsi', '1');
    b.style.cssText = 'min-height:44px;width:' + o.width + 'px;max-width:100%;border:1px solid #747775;border-radius:4px;background:#fff;color:#1f1f1f;font:500 14px sans-serif';
    b.onclick = function () { window.__gsi.init.callback({ credential: '${FAKE_CREDENTIAL}', select_by: 'btn' }); };
    el.appendChild(b);
  }
} } };`;

const cors = (origin) => ({ 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true', 'content-type': 'application/json' });
const problem = (status, code, message) => ({ type: 'about:blank', title: 'x', status, detail: message, error: { code, message, details: [] } });

/**
 * A page with the Google stub and the API MOCK for /auth/google. `google` is 'ok' | 'mismatch' | 'network'; `script` is
 * 'stub' | 'fail'. Returns what the page sent.
 */
async function preparePage(browser, { width, lname, google, script = 'stub' }) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, locale: lname === 'bn' ? 'bn-BD' : 'en-US' });
  const page = await context.newPage();
  const seen = { gsiLoads: 0, googlePosts: [], googleHosts: new Set(), consoleText: [], errors: [] };
  page.on('pageerror', (e) => seen.errors.push(e.message.slice(0, 120)));
  page.on('console', (m) => seen.consoleText.push(m.text()));
  page.on('request', (req) => {
    const u = new URL(req.url());
    if (/google/.test(u.hostname)) seen.googleHosts.add(`${u.origin}${u.pathname}`);
  });
  await page.route(GSI, async (route) => {
    seen.gsiLoads++;
    if (script === 'fail') return route.abort('failed');
    return route.fulfill({ status: 200, contentType: 'text/javascript', body: GSI_STUB });
  });
  await page.route(`${API}/api/v1/auth/google`, async (route) => {
    const req = route.request();
    const origin = req.headers().origin ?? WEB;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors(origin), 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST' } });
    seen.googlePosts.push({ url: req.url(), body: req.postData(), contentType: req.headers()['content-type'] });
    // MOCK responses (not the real API):
    if (google === 'network') return route.abort('failed');
    if (google === 'mismatch') return route.fulfill({ status: 409, headers: cors(origin), body: JSON.stringify(problem(409, 'GOOGLE_ACCOUNT_MISMATCH', 'This account is linked to a different Google account.')) });
    return route.fulfill({ status: 200, headers: cors(origin), body: JSON.stringify({ data: { accessToken: 'mock-access-token', expiresIn: 900, tokenType: 'Bearer', user: { ...FAKE_USER, locale: lname } } }) });
  });
  // The signed-in header asks for notifications: MOCK an empty list so the check does not depend on the real API.
  await page.route(`${API}/api/v1/notifications**`, (route) => {
    const origin = route.request().headers().origin ?? WEB;
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors(origin), 'access-control-allow-headers': 'content-type, authorization' } });
    return route.fulfill({ status: 200, headers: cors(origin), body: JSON.stringify({ data: { items: [], unreadCount: 0, page: 1, pageSize: 20, totalCount: 0 } }) });
  });
  return { page, seen };
}

const accountButton = (page) => page.locator('header button[aria-haspopup="menu"]', { hasText: FAKE_USER.fullName });
const rawCodeShown = (page) => page.evaluate(() => /GOOGLE_[A-Z_]+|EMAIL_NOT_VERIFIED|PASSWORD_AND_2FA_REQUIRED/.test(document.body.innerText));
const credentialKept = (page) => page.evaluate((c) => {
  const all = [document.cookie, ...Object.keys(localStorage).map((k) => localStorage.getItem(k)), ...Object.keys(sessionStorage).map((k) => sessionStorage.getItem(k))].join(' ');
  return all.includes(c) || all.includes('fakepayload');
}, FAKE_CREDENTIAL);

(async () => {
  const browser = await launch();

  // The Google script is not loaded off the sign-in screen.
  {
    const { page, seen } = await preparePage(browser, { width: 1280, lname: 'en', google: 'ok' });
    await page.goto(`${WEB}/`, { waitUntil: 'networkidle', timeout: 120000 });
    r.check('home page: Google script not loaded', seen.gsiLoads === 0 && seen.googleHosts.size === 0, [...seen.googleHosts].join(' '));
    await page.context().close();
  }

  for (const [lname, prefix, width] of [['en', '', 1280], ['bn', '/bn', 360], ['en', '', 360], ['bn', '/bn', 1280]]) {
    const tag = `${lname} ${width}px`;
    const label = MSG[lname].Auth.googleSignInButton;
    const text = (key) => GOOGLE_TEXT[key][lname];
    const loginUrl = `${WEB}${prefix}/auth/login`;

    // Success
    {
      const { page, seen } = await preparePage(browser, { width, lname, google: 'ok' });
      const res = await page.goto(loginUrl, { waitUntil: 'networkidle', timeout: 120000 });
      const csp = res.headers()['content-security-policy'] ?? '';
      // Parsed per directive and compared token by token (exact values and prefixes, no unanchored patterns).
      const dirs = Object.fromEntries(csp.split(';').map((d) => d.trim().split(/\s+/)).filter((d) => d[0]).map(([n, ...v]) => [n, v]));
      const googleIn = (name) => (dirs[name] ?? []).filter((t) => t === 'https://accounts.google.com' || t.startsWith('https://accounts.google.com/') || t.startsWith('https://accounts.google.com:'));
      const allGoogle = Object.keys(dirs).flatMap(googleIn);
      const gsiOk = googleIn('script-src').some((t) => t === 'https://accounts.google.com/gsi/client')
        && googleIn('frame-src').length === 1 && googleIn('frame-src')[0] === 'https://accounts.google.com/gsi/'
        && googleIn('connect-src').some((t) => t === 'https://accounts.google.com/gsi/')
        && allGoogle.every((t) => t.startsWith('https://accounts.google.com/gsi/'));
      r.check(`[${tag}] CSP allows only Google's /gsi/ paths`, gsiOk, csp.slice(0, 300));
      r.check(`[${tag}] label is "${label}" (no "Workspace OIDC")`, !/Workspace|OIDC/.test(label) && label.normalize('NFC') === (lname === 'bn' ? 'Google দিয়ে সাইন ইন' : 'Sign in with Google').normalize('NFC'));
      const fake = page.locator('[data-fake-gsi]');
      await fake.waitFor({ timeout: 30000 });
      const init = await page.evaluate(() => ({ ...window.__gsi.init, callback: typeof window.__gsi.init.callback, renders: window.__gsi.renders }));
      r.check(`[${tag}] Google script loaded once and initialised with the configured client id, popup, no auto-select`, seen.gsiLoads === 1 && /\.apps\.googleusercontent\.com$/.test(init.client_id) && init.ux_mode === 'popup' && init.auto_select === false && init.callback === 'function', JSON.stringify(init).slice(0, 200));
      r.check(`[${tag}] Google button asked for "sign in with" in ${lname}, width within 200-400 px`, init.renders.length >= 1 && init.renders.at(-1).text === 'signin_with' && init.renders.at(-1).locale === lname && init.renders.at(-1).width >= 200 && init.renders.at(-1).width <= 400, JSON.stringify(init.renders.at(-1)));
      r.check(`[${tag}] no horizontal overflow`, await noOverflow(page));
      await axeCheck(page, `${tag} sign-in with Google button`);

      await fake.click();
      await accountButton(page).waitFor({ timeout: 30000 });
      await page.waitForURL((u) => u.pathname === (prefix || '/'), { timeout: 30000 });
      r.check(`[${tag}] success: credential sent once, only as { idToken } to the configured API`, seen.googlePosts.length === 1 && seen.googlePosts[0].url === `${API}/api/v1/auth/google` && seen.googlePosts[0].body === JSON.stringify({ idToken: FAKE_CREDENTIAL }), JSON.stringify(seen.googlePosts));
      r.check(`[${tag}] success: signed-in header shows the account menu and the page went home`, (await accountButton(page).count()) === 1);
      r.check(`[${tag}] credential is not in cookies or web storage, nor in the console`, !(await credentialKept(page)) && !seen.consoleText.some((t) => t.includes('fakepayload')));
      r.check(`[${tag}] no page errors`, seen.errors.length === 0, seen.errors.join(' | '));
      await page.context().close();
    }

    // GOOGLE_ACCOUNT_MISMATCH
    {
      const { page, seen } = await preparePage(browser, { width, lname, google: 'mismatch' });
      await page.goto(loginUrl, { waitUntil: 'networkidle', timeout: 120000 });
      await page.locator('[data-fake-gsi]').click();
      const alert = page.locator('main [role="alert"]');
      await alert.waitFor({ timeout: 30000 });
      r.check(`[${tag}] mismatch: plain ${lname} message, no raw code`, (await alert.innerText()).trim() === text('mismatch') && !(await rawCodeShown(page)), await alert.innerText());
      r.check(`[${tag}] mismatch: still signed out, still on the sign-in page`, (await accountButton(page).count()) === 0 && /\/auth\/login/.test(page.url()));
      r.check(`[${tag}] mismatch: the password sign-in button works again`, await page.locator('form').getByRole('button', { name: MSG[lname].Auth.signInButton, exact: true }).isEnabled());
      await axeCheck(page, `${tag} Google mismatch error`);
      r.check(`[${tag}] mismatch: no page errors`, seen.errors.length === 0, seen.errors.join(' | '));
      await page.context().close();
    }

    // Network failure on POST /auth/google
    {
      const { page, seen } = await preparePage(browser, { width, lname, google: 'network' });
      await page.goto(loginUrl, { waitUntil: 'networkidle', timeout: 120000 });
      await page.locator('[data-fake-gsi]').click();
      const alert = page.locator('main [role="alert"]');
      await alert.waitFor({ timeout: 30000 });
      r.check(`[${tag}] network failure: plain ${lname} message`, (await alert.innerText()).trim() === text('network'), await alert.innerText());
      r.check(`[${tag}] network failure: still signed out`, (await accountButton(page).count()) === 0 && seen.googlePosts.length === 1);
      await axeCheck(page, `${tag} Google network error`);
      await page.context().close();
    }

    // Google's script cannot load (blocked or offline): a disabled button with the same name, and a reason
    {
      const { page } = await preparePage(browser, { width, lname, google: 'ok', script: 'fail' });
      await page.goto(loginUrl, { waitUntil: 'networkidle', timeout: 120000 });
      const fallback = page.getByRole('button', { name: label, exact: true });
      await page.getByText(text('scriptFailed')).waitFor({ timeout: 30000 });
      r.check(`[${tag}] script failed: button named "${label}" is disabled and the reason is shown`, (await fallback.count()) === 1 && (await fallback.isDisabled()) && (await fallback.innerText()).trim() === label);
      await axeCheck(page, `${tag} Google script failed`);
      await page.context().close();
    }
  }

  // Without a client id (another build): disabled, "Not configured", no Google script at all
  const unconfigured = process.env.E2E_UNCONFIGURED_WEB_URL;
  if (unconfigured) {
    for (const [lname, prefix] of [['en', ''], ['bn', '/bn']]) {
      const page = await (await browser.newContext()).newPage();
      const googleRequests = [];
      page.on('request', (req) => { if (/google/.test(new URL(req.url()).hostname)) googleRequests.push(req.url()); });
      const res = await page.goto(`${unconfigured}${prefix}/auth/login`, { waitUntil: 'networkidle', timeout: 180000 });
      const button = page.getByRole('button', { name: MSG[lname].Auth.googleSignInButton, exact: true });
      await button.waitFor({ timeout: 60000 });
      r.check(`[unconfigured ${lname}] button disabled with "${GOOGLE_TEXT.notConfigured[lname]}" title, no Google script, no Google in the CSP`, (await button.isDisabled()) && (await button.getAttribute('title')) === GOOGLE_TEXT.notConfigured[lname] && googleRequests.length === 0 && !/google/.test(res.headers()['content-security-policy'] ?? ''), googleRequests.join(' '));
      await page.context().close();
    }
  } else {
    console.log('SKIP  unconfigured build check (set E2E_UNCONFIGURED_WEB_URL)');
  }

  await browser.close();
  process.exit(r.finish() ? 0 : 1);
})().catch((e) => { console.log('FAIL  unexpected error:', e); process.exit(1); });
