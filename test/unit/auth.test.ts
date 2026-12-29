import { describe, expect, it } from 'vitest';
import { authSuite, ORIGIN, TEST_PASS, TEST_USER } from '../shared/auth.ts';
import { makeApp } from './testApp.ts';

const { app } = makeApp();
describe('node: auth', () =>
  authSuite({ call: (u, i) => Promise.resolve(app.request(u, i)), ipHeader: 'x-test-ip', cookieName: 'harriman', secure: false }));

const json = { 'content-type': 'application/json', origin: ORIGIN };
const loginReq = (ip: string, password = TEST_PASS) => ({
  method: 'POST',
  headers: { ...json, 'x-test-ip': ip },
  body: JSON.stringify({ username: TEST_USER, password }),
});
const sessionCookie = (res: Response) => (res.headers.get('set-cookie') ?? '').split(';')[0] as string;

describe('node: auth with a fake clock', () => {
  it('expires sessions absolutely after SESSION_DAYS', async () => {
    let now = 1_000_000;
    const { app } = makeApp({ clock: () => now, env: { SESSION_DAYS: '2' } });
    const cookie = sessionCookie(await app.request(`${ORIGIN}/api/login`, loginReq('198.51.100.1')));
    const meta = () => app.request(`${ORIGIN}/api/meta`, { headers: { cookie } });
    expect((await meta()).status).toBe(200);
    now += 2 * 86_400_000 - 1;
    expect((await meta()).status).toBe(200);
    now += 1;
    expect((await meta()).status).toBe(401);
  });

  it.each<Record<string, string>>([
    { HARRIMAN_PASSWORD: 'a completely new password' },
    { HARRIMAN_USERNAME: 'someone-else' },
    { ARR_MCP_TOKEN: 'rotated-token' },
  ])('ends every session when credentials change: %o', async (env) => {
    const before = makeApp();
    const cookie = sessionCookie(await before.app.request(`${ORIGIN}/api/login`, loginReq('198.51.100.2')));
    const meta = (a: typeof before.app) => a.request(`${ORIGIN}/api/meta`, { headers: { cookie } });
    expect((await meta(before.app)).status).toBe(200);
    // Same session store, new configuration: as after a restart with changed credentials.
    const after = makeApp({ env, sessions: before.store });
    expect((await meta(after.app)).status).toBe(401);
  });

  it('caps attempts at 30 a minute across addresses', async () => {
    let now = 5_000_000;
    const { app } = makeApp({ clock: () => now });
    for (let i = 0; i < 30; i++) {
      expect((await app.request(`${ORIGIN}/api/login`, loginReq(`192.0.2.${i}`, 'wrong password!'))).status).toBe(401);
    }
    expect((await app.request(`${ORIGIN}/api/login`, loginReq('192.0.2.200'))).status).toBe(429);
    now += 60_000;
    expect((await app.request(`${ORIGIN}/api/login`, loginReq('192.0.2.200'))).status).toBe(204);
  });

  it('cannot be beaten by a concurrent burst from one address', async () => {
    const { app } = makeApp({ clock: () => 9_000_000 });
    const res = await Promise.all(
      Array.from({ length: 20 }, () => app.request(`${ORIGIN}/api/login`, loginReq('198.51.100.50', 'wrong password!'))),
    );
    expect(res.filter((r) => r.status === 401)).toHaveLength(5);
    expect(res.filter((r) => r.status === 429)).toHaveLength(15);
  });

  it('treats addresses in one IPv6 /64 as one client', async () => {
    const { app } = makeApp({ clock: () => 9_000_000 });
    for (let i = 0; i < 5; i++) {
      await app.request(`${ORIGIN}/api/login`, loginReq(`2001:db8:1:2::${i + 1}`, 'wrong password!'));
    }
    expect((await app.request(`${ORIGIN}/api/login`, loginReq('2001:db8:1:2:ffff::9'))).status).toBe(429);
    expect((await app.request(`${ORIGIN}/api/login`, loginReq('2001:db8:1:3::1'))).status).toBe(204);
  });

  it('honours ALLOWED_HOSTS for the API, with security headers on the refusal', async () => {
    const { app } = makeApp({ env: { ALLOWED_HOSTS: 'harriman.test' } });
    expect((await app.request(`${ORIGIN}/api/meta`)).status).toBe(401);
    const refused = await app.request('https://evil.test/api/meta');
    expect(refused.status).toBe(403);
    expect(refused.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(refused.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('keeps /healthz answering for any Host, so the container healthcheck works behind ALLOWED_HOSTS', async () => {
    const { app } = makeApp({ env: { ALLOWED_HOSTS: 'harriman.test' } });
    expect(await (await app.request('http://127.0.0.1:8080/healthz')).text()).toBe('ok');
  });

  it('never logs the submitted username or password', async () => {
    const events: Record<string, unknown>[] = [];
    const { app } = makeApp({ log: (e) => events.push(e) });
    await app.request(`${ORIGIN}/api/login`, {
      method: 'POST',
      headers: { ...json, 'x-test-ip': '198.51.100.9' },
      body: JSON.stringify({ username: 'secret-user', password: 'secret-pass-123' }),
    });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ event: 'login_failed', ip: '198.51.100.9' });
    expect(JSON.stringify(events)).not.toMatch(/secret-user|secret-pass/);
  });
});

describe('node: malformed bodies still use up throttle slots', () => {
  it('does not give the slot back for bad requests', async () => {
    const { app } = makeApp({ clock: () => 7_000_000 });
    const bad = () =>
      app.request(`${ORIGIN}/api/login`, { method: 'POST', headers: { ...json, 'x-test-ip': '198.51.100.88' }, body: '{nope' });
    for (let i = 0; i < 5; i++) expect((await bad()).status).toBe(400);
    expect((await bad()).status).toBe(429);
  });
});

describe('node: route walk', () => {
  // The only routes that may answer without a session. Anything else must be denied.
  const PUBLIC = new Set(['GET /healthz', 'ALL /healthz', 'POST /api/login', 'GET /*', 'ALL /*']);

  it('denies every registered route without a session, and fails on any new public route', async () => {
    const { app } = makeApp({ staticHandler: (c) => c.text('shell') });
    const unexpected: string[] = [];
    let walked = 0;
    for (const r of app.routes) {
      if (PUBLIC.has(`${r.method} ${r.path}`)) continue;
      if (!r.path.startsWith('/api')) {
        unexpected.push(`${r.method} ${r.path}`); // a new route outside /api would be public
        continue;
      }
      const path = r.path.replace(/:[^/]+/g, 'x').replace(/\*/g, 'x');
      const method = r.method === 'ALL' ? 'GET' : r.method;
      const res = await app.request(`${ORIGIN}${path}`, {
        method,
        headers: { ...json, 'x-test-ip': '198.51.100.77' },
        body: method === 'POST' ? '{}' : undefined,
      });
      expect(res.status, `${r.method} ${r.path}`).toBe(401);
      walked++;
    }
    expect(unexpected).toEqual([]);
    expect(walked).toBeGreaterThanOrEqual(3); // meta, logout, the /api/* guards
  });

  it('would catch a data route added outside /api', async () => {
    const { app } = makeApp();
    app.get('/metrics', (c) => c.text('secret data'));
    const stray = app.routes.filter((r) => !r.path.startsWith('/api') && !PUBLIC.has(`${r.method} ${r.path}`));
    expect(stray.map((r) => r.path)).toContain('/metrics');
  });
});
