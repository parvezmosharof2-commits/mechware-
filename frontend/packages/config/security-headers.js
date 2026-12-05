/**
 * HTTP security headers for the Next.js apps (web and console).
 *
 * Finding #7 of the 2026-11-04 independent test (threat model M5): the API sent strict headers, but the two Next.js apps
 * sent none, so a page could be framed (clickjacking), sniffed, or load script from anywhere.
 *
 * Scripts: a fresh nonce per request (set by each app's middleware) with 'strict-dynamic', and no 'unsafe-inline'. An
 * injected <script> or inline event handler therefore does not run, which is what stands between an XSS bug and the
 * in-memory access token. Styles keep 'unsafe-inline' (the UI and next/font use inline styles; CSS cannot run code).
 * Everything else is locked down: no plugins, no framing, no foreign forms, and API calls only to this app, the MECHWARE
 * API and, when Google sign-in is configured, Google's sign-in endpoints.
 *
 * With 'strict-dynamic' a host in script-src means nothing to modern browsers, so Google's sign-in library is added by
 * our own nonced code (document.createElement), which 'strict-dynamic' trusts.
 */

const CSP_REPORT_PATH = '/api/csp-report';

/**
 * The origin of the live SCADA demo the company profile may frame (env SCADA_DEMO_URL), or null when unset or unsafe.
 * Only https, or http on this PC while developing; no credentials, no IP literal tricks beyond localhost. The URL itself
 * may carry a path; only its origin goes into frame-src.
 *
 * @param {string | undefined} raw
 * @param {boolean} isDev
 * @returns {string | null}
 */
function scadaDemoOrigin(raw, isDev) {
  if (!raw || typeof raw !== 'string') return null;
  let u;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.username || u.password) return null;
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (u.protocol === 'https:' && !local) return u.origin;
  if (isDev && local && (u.protocol === 'http:' || u.protocol === 'https:')) return u.origin;
  return null;
}

/**
 * SCADA_DEMO_EMBED=1: show the live SCADA demo inside the company profile box. Only for a demo that lets visitors in without a
 * sign-in: inside another site's frame the SCADA's sign-in cookie (SameSite=Strict) is never sent, so a login cannot work there.
 * Unset (the default): the "Try the live demo" button opens the demo, with its sign-in page, in a new tab.
 *
 * @returns {boolean}
 */
function scadaDemoEmbed() {
  return process.env.SCADA_DEMO_EMBED === '1';
}

/**
 * @param {{ apiBaseUrl?: string, googleSignIn?: boolean, isDev?: boolean, frameOrigins?: string[], nonce: string }} options
 * @returns {string}
 */
function contentSecurityPolicy(options) {
  const { apiBaseUrl = 'http://localhost:5000', googleSignIn = false, isDev = false, frameOrigins = [], nonce } = options;
  if (!nonce || !/^[A-Za-z0-9+/=_-]{16,}$/.test(nonce)) throw new Error('A random nonce of at least 16 characters is required.');
  const api = new URL(apiBaseUrl).origin;
  // Google Identity Services, and only its /gsi/ paths (Google's documented CSP for the sign-in button): the script, its
  // stylesheet, the button iframe and its status calls. Nothing else on accounts.google.com is allowed.
  const gsi = (path) => (googleSignIn ? [`https://accounts.google.com/gsi/${path}`] : []);

  return [
    "default-src 'self'",
    // 'strict-dynamic' lets the nonced Next.js bootstrap load its chunks (and the Google script our code adds); host
    // lists are then ignored by modern browsers, so the GIS URL only helps browsers without 'strict-dynamic'.
    // 'unsafe-eval' only in development, where React Refresh needs it.
    [`script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`, ...gsi('client'), isDev ? "'unsafe-eval'" : ''].filter(Boolean).join(' '),
    ["style-src 'self' 'unsafe-inline'", ...gsi('style')].join(' '),
    // The API serves product pictures; over http (dev and local tests) its origin must be named, https: alone does not cover it.
    ["img-src 'self' data: blob: https:", api].join(' '),
    // The API serves the company profile's videos (and the hero reel); without this, media-src falls back to default-src 'self'.
    ["media-src 'self' blob:", api].join(' '),
    "font-src 'self' data:",
    ["connect-src 'self'", api, isDev ? 'ws:' : '', ...gsi('')].filter(Boolean).join(' '),
    // Framed: Google's sign-in button and, on the web app, the live SCADA demo origin (scadaDemoOrigin); nothing else.
    (() => {
      const frames = [...gsi(''), ...frameOrigins];
      return ['frame-src', ...(frames.length ? frames : ["'none'"])].join(' ');
    })(),
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    // Violations are reported to this same app (see csp-report.js), so no CORS and no third party sees the URLs. Only
    // report-uri: every major browser sends it at once, while adding report-to makes Chrome switch to the batched
    // Reporting API, which was not delivered at all over plain HTTP in testing.
    `report-uri ${CSP_REPORT_PATH}`
  ].join('; ');
}

/** A fresh, unguessable nonce for one response (Web Crypto, so it works in the edge middleware). */
function createNonce() {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

/**
 * The static headers, sent on every response. The CSP is not among them: it carries a per-request nonce, so each app's
 * middleware sets it (see contentSecurityPolicy).
 *
 * @param {{ googleSignIn?: boolean, allowPopups?: boolean }} options
 * @returns {{ key: string, value: string }[]}
 */
function securityHeaders(options = {}) {
  const { googleSignIn = false, allowPopups = false } = options;
  return [
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Permissions-Policy', value: 'accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()' },
    // Ignored by browsers over plain HTTP, so it is harmless on localhost and active once served over HTTPS.
    { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
    // Google's sign-in popup must be able to reply to the opener; otherwise keep the window isolated.
    { key: 'Cross-Origin-Opener-Policy', value: allowPopups || googleSignIn ? 'same-origin-allow-popups' : 'same-origin' }
  ];
}

/**
 * Applies a nonce CSP to one middleware pass: the request carries it (Next.js reads the nonce from the request's CSP and
 * stamps it on its own scripts; x-nonce is for any Script the app renders) and the response sends it to the browser.
 *
 * @param {Headers} requestHeaders mutable copy of the incoming request headers
 * @param {{ apiBaseUrl?: string, googleSignIn?: boolean, isDev?: boolean }} options
 * @returns {string} the CSP value to set on the response
 */
function applyNonceCsp(requestHeaders, options = defaultCspOptions()) {
  const nonce = createNonce();
  const csp = contentSecurityPolicy({ ...options, nonce });
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);
  return csp;
}

/**
 * The CSP inputs both apps share, from the build environment, so the two policies cannot drift apart. `withScadaDemo`
 * (web app only) adds the live SCADA demo origin to frame-src; SCADA_DEMO_URL is read at runtime, so a new address
 * needs a restart, not a rebuild.
 */
function defaultCspOptions({ withScadaDemo = false } = {}) {
  const isDev = process.env.NODE_ENV !== 'production';
  // Framed only when SCADA_DEMO_EMBED=1 (the demo lets visitors in without a sign-in); otherwise the demo opens in a new tab
  // and nothing needs to be framed.
  const demo = withScadaDemo && scadaDemoEmbed() ? scadaDemoOrigin(process.env.SCADA_DEMO_URL, isDev) : null;
  return {
    apiBaseUrl: process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:5000',
    googleSignIn: Boolean(process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID),
    isDev,
    frameOrigins: demo ? [demo] : []
  };
}

/**
 * Paths the middleware passes straight through (files, API routes): they still get the CSP, but no locale routing or
 * sign-in redirect. Everything except Next's own hashed build output goes through the middleware, so no page or public
 * file is ever served without a policy.
 */
function isAssetOrApiPath(pathname) {
  return /^\/api(\/|$)/.test(pathname) || /\.[^/]+$/.test(pathname);
}

module.exports = { securityHeaders, applyNonceCsp, defaultCspOptions, isAssetOrApiPath, scadaDemoOrigin, scadaDemoEmbed };
