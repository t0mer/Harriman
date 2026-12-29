import { describe, expect, it } from 'vitest';

export const TEST_USER = 'walter';
export const TEST_PASS = 'correct horse battery';
export const ORIGIN = 'https://harriman.test';

export type AuthTarget = {
  call: (url: string, init?: RequestInit) => Promise<Response>;
  /** Header the platform trusts for the client address (test seam / CF-Connecting-IP). */
  ipHeader: string;
  cookieName: string;
  secure: boolean;
};

let ipCounter = 0;
/** A fresh client address per test so throttle state never leaks between tests. */
const freshIp = () => `203.0.113.${++ipCounter % 250}`;

export function authSuite(t: AuthTarget): void {
  const post = (path: string, body: unknown, o: { ip?: string; origin?: string | null; ct?: string; cookie?: string; raw?: string; headers?: Record<string, string> } = {}) => {
    const headers: Record<string, string> = { [t.ipHeader]: o.ip ?? freshIp(), 'content-type': o.ct ?? 'application/json', ...o.headers };
    if (o.origin !== null) headers['origin'] = o.origin ?? ORIGIN;
    if (o.cookie) headers['cookie'] = o.cookie;
    return t.call(`${ORIGIN}${path}`, { method: 'POST', headers, body: o.raw ?? JSON.stringify(body) });
  };
  const get = (path: string, cookie?: string, ip = freshIp()) =>
    t.call(`${ORIGIN}${path}`, { headers: { [t.ipHeader]: ip, ...(cookie ? { cookie } : {}) } });
  const login = async (ip = freshIp()) => {
    const res = await post('/api/login', { username: TEST_USER, password: TEST_PASS }, { ip });
    expect(res.status).toBe(204);
    const setCookie = res.headers.get('set-cookie') ?? '';
    return setCookie.split(';')[0] as string;
  };

  describe('without a session', () => {
    it('denies data routes with login_required, before anything else', async () => {
      for (const path of ['/api/meta', '/api/nope', '/api/panels/health']) {
        const res = await get(path);
        expect(res.status).toBe(401);
        expect(await res.json()).toEqual({ error: 'login_required' });
        expect(res.headers.get('cache-control')).toBe('no-store');
      }
    });
    it('denies logout', async () => {
      expect((await post('/api/logout', {})).status).toBe(401);
    });
    it('rejects unsupported methods with 405', async () => {
      for (const method of ['PUT', 'DELETE', 'PATCH']) {
        const res = await t.call(`${ORIGIN}/api/meta`, { method, headers: { origin: ORIGIN } });
        expect(res.status).toBe(405);
      }
    });
    it('rejects cross-site fetches', async () => {
      const res = await t.call(`${ORIGIN}/api/meta`, { headers: { 'sec-fetch-site': 'cross-site' } });
      expect(res.status).toBe(403);
    });
  });

  describe('login', () => {
    it('sets a hardened session cookie and unlocks the API', async () => {
      const res = await post('/api/login', { username: TEST_USER, password: TEST_PASS });
      expect(res.status).toBe(204);
      const sc = res.headers.get('set-cookie') ?? '';
      expect(sc).toMatch(new RegExp(`^${t.cookieName}=[A-Za-z0-9_-]{43};`));
      expect(sc).toContain('HttpOnly');
      expect(sc).toContain('SameSite=Lax');
      expect(sc).toContain('Path=/');
      expect(sc).toContain('Max-Age=2592000');
      expect(/;\s*Secure/i.test(sc)).toBe(t.secure);
      const meta = await get('/api/meta', sc.split(';')[0]);
      expect(meta.status).toBe(200);
      expect(await meta.json()).toMatchObject({ theme: 'system', panels: [], services: [] });
    });
    it('gives the same 401 for a wrong user and a wrong password, with no cookie', async () => {
      const a = await post('/api/login', { username: 'nobody', password: TEST_PASS });
      const b = await post('/api/login', { username: TEST_USER, password: 'not the password!' });
      expect(a.status).toBe(401);
      expect(b.status).toBe(401);
      expect(await a.text()).toBe(await b.text());
      expect(a.headers.get('set-cookie')).toBeNull();
      expect(b.headers.get('set-cookie')).toBeNull();
    });
    it('refuses a missing or foreign Origin', async () => {
      expect((await post('/api/login', { username: TEST_USER, password: TEST_PASS }, { origin: null })).status).toBe(403);
      expect((await post('/api/login', { username: TEST_USER, password: TEST_PASS }, { origin: 'https://evil.test' })).status).toBe(403);
      expect((await post('/api/login', { username: TEST_USER, password: TEST_PASS }, { origin: 'not a url' })).status).toBe(403);
    });
    it('requires a JSON content type and a well-formed body', async () => {
      expect((await post('/api/login', {}, { ct: 'text/plain', raw: 'x' })).status).toBe(415);
      expect((await post('/api/login', {}, { raw: '{not json' })).status).toBe(400);
      expect((await post('/api/login', { username: 1, password: 2 })).status).toBe(400);
      expect((await post('/api/login', {}, { raw: 'x'.repeat(5000) })).status).toBe(413);
      const chunked = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('x'.repeat(5000))); c.close(); } });
      const streamed = await t.call(`${ORIGIN}/api/login`, {
        method: 'POST',
        headers: { [t.ipHeader]: freshIp(), origin: ORIGIN, 'content-type': 'application/json' },
        body: chunked,
        duplex: 'half',
      } as RequestInit);
      expect(streamed.status).toBe(413);
    });
  });

  describe('sessions', () => {
    it('logout kills the session on the server, not just the cookie', async () => {
      const cookie = await login();
      expect((await get('/api/meta', cookie)).status).toBe(200);
      const out = await post('/api/logout', {}, { cookie });
      expect(out.status).toBe(204);
      expect(out.headers.get('set-cookie') ?? '').toMatch(/Max-Age=0|Expires=/i);
      expect((await get('/api/meta', cookie)).status).toBe(401);
    });
    it('answers 404 JSON for unknown API paths once logged in, never the app shell', async () => {
      const res = await get('/api/definitely-not-a-route', await login());
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: 'not_found' });
    });
    it('rejects a forged session id', async () => {
      expect((await get('/api/meta', `${t.cookieName}=${'A'.repeat(43)}`)).status).toBe(401);
    });
  });

  describe('throttling', () => {
    it('blocks an address after 5 failures, even for correct credentials, and spares others and live sessions', async () => {
      const ip = freshIp();
      const cookie = await login(ip);
      for (let i = 0; i < 5; i++) {
        expect((await post('/api/login', { username: TEST_USER, password: 'wrong password!' }, { ip })).status).toBe(401);
      }
      const blocked = await post('/api/login', { username: TEST_USER, password: TEST_PASS }, { ip });
      expect(blocked.status).toBe(429);
      expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
      expect((await get('/api/meta', cookie, ip)).status).toBe(200);
      expect((await post('/api/login', { username: TEST_USER, password: TEST_PASS })).status).toBe(204);
    });
  });

  describe('headers', () => {
    it('sends the security headers on health and API responses', async () => {
      for (const res of [await get('/healthz'), await get('/api/meta')]) {
        expect(res.headers.get('content-security-policy')).toContain("script-src 'self'");
        expect(res.headers.get('content-security-policy')).not.toContain('unsafe-inline');
        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
        expect(res.headers.get('referrer-policy')).toBe('no-referrer');
      }
    });
  });
}
