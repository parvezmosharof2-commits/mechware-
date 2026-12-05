import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// index.ts re-exports its siblings without file extensions (as the bundler expects); let Node find the .ts files.
registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (error) {
      if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) return next(`${specifier}.ts`, context);
      throw error;
    }
  }
});
const { MechWareApiClient, defaultTokenVault, problemCode } = await import('../src/index.ts');

interface Seen { url: string; method: string; body: string; credentials: RequestCredentials | undefined; auth: string | null }
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  defaultTokenVault.clear();
});

function fakeFetch(responses: Array<() => Response>): Seen[] {
  const seen: Seen[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    seen.push({ url: String(input), method: init?.method ?? 'GET', body: String(init?.body ?? ''), credentials: init?.credentials, auth: headers.get('Authorization') });
    const next = responses.shift();
    if (!next) throw new Error(`unexpected request ${String(input)}`);
    return next();
  }) as typeof fetch;
  return seen;
}

const json = (status: number, body: unknown) => () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const user = { id: 'u1', email: 'buyer@example.com', fullName: 'Buyer', roles: ['buyer'], permissions: [], locale: 'en', twoFactorEnabled: false };

test('googleLogin posts only the ID token to /api/v1/auth/google on the configured API and keeps the access token in memory', async () => {
  const seen = fakeFetch([json(200, { data: { accessToken: 'access-1', expiresIn: 900, tokenType: 'Bearer', user } })]);
  const client = new MechWareApiClient({ baseUrl: 'https://api.example.test/' });
  const res = await client.googleLogin('h.p.s');

  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, 'https://api.example.test/api/v1/auth/google');
  assert.equal(seen[0].method, 'POST');
  assert.deepEqual(JSON.parse(seen[0].body), { idToken: 'h.p.s' });
  assert.equal(seen[0].credentials, 'include', 'the refresh cookie must be set by the response');
  assert.equal(res.data.user?.email, 'buyer@example.com');
  assert.equal(defaultTokenVault.getToken(), 'access-1');
});

test('a refused Google sign-in throws the problem with its code and starts no session', async () => {
  fakeFetch([json(409, { type: 't', title: 'Conflict', status: 409, detail: 'd', error: { code: 'GOOGLE_ACCOUNT_MISMATCH', message: 'm', details: [] } })]);
  const client = new MechWareApiClient({ baseUrl: 'https://api.example.test' });
  await assert.rejects(client.googleLogin('h.p.s'), (err: unknown) => problemCode(err) === 'GOOGLE_ACCOUNT_MISMATCH');
  assert.equal(defaultTokenVault.getToken(), null);
});

test('a 401 (expired token, locked account) is not retried through the refresh cookie, so the credential is sent once', async () => {
  const seen = fakeFetch([json(401, { type: 't', title: 'Unauthorized', status: 401, detail: 'expired' })]);
  let unauthorized = 0;
  const client = new MechWareApiClient({ baseUrl: 'https://api.example.test', onUnauthorized: () => { unauthorized++; } });
  await assert.rejects(client.googleLogin('h.p.s'), (err: unknown) => (err as { status: number }).status === 401);
  assert.equal(seen.length, 1, 'no /auth/refresh call and no second /auth/google');
  assert.equal(unauthorized, 1);
});

test('a network failure reaches the caller as a non-HTTP error', async () => {
  globalThis.fetch = (async () => { throw new TypeError('Failed to fetch'); }) as typeof fetch;
  const client = new MechWareApiClient({ baseUrl: 'https://api.example.test' });
  await assert.rejects(client.googleLogin('h.p.s'), (err: unknown) => err instanceof TypeError && !('status' in (err as object)));
});
