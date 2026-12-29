import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { TEST_PASS, TEST_USER } from '../shared/auth.ts';

const env = {
  ARR_MCP_URL: 'http://arr-mcp:6060/mcp',
  ARR_MCP_TOKEN: 'arr-token-for-tests',
  HARRIMAN_USERNAME: TEST_USER,
  HARRIMAN_PASSWORD: TEST_PASS,
};
const procs: ChildProcess[] = [];
afterEach(() => {
  for (const p of procs.splice(0)) p.kill('SIGKILL');
});

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

function start(extra: Record<string, string>) {
  const p = spawn('node', ['--experimental-strip-types', '--no-warnings', 'src/platform/node/main.ts'], {
    env: { PATH: process.env['PATH'] ?? '', ...extra },
  });
  procs.push(p);
  let out = '';
  p.stdout?.on('data', (d: Buffer) => (out += d.toString()));
  p.stderr?.on('data', (d: Buffer) => (out += d.toString()));
  const ready = async () => {
    for (let i = 0; i < 100 && !out.includes('listening'); i++) await new Promise((r) => setTimeout(r, 50));
    expect(out).toContain('listening');
  };
  return { p, ready, output: () => out };
}

describe('node entry point', () => {
  it('serves /healthz, logs in over a real socket, and shuts down on SIGTERM', async () => {
    const port = await freePort();
    const { p, ready } = start({ ...env, PORT: String(port) });
    await ready();
    const base = `http://127.0.0.1:${port}`;
    expect(await (await fetch(`${base}/healthz`)).text()).toBe('ok');

    const login = await fetch(`${base}/api/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({ username: TEST_USER, password: TEST_PASS }),
    });
    expect(login.status).toBe(204);
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0] as string;
    expect(cookie).toMatch(/^harriman=/); // COOKIE_SECURE defaults to false on Node
    expect((await fetch(`${base}/api/meta`, { headers: { cookie } })).status).toBe(200);
    expect((await fetch(`${base}/api/meta`)).status).toBe(401);

    const t0 = Date.now();
    p.kill('SIGTERM');
    const [code] = (await once(p, 'exit')) as [number | null];
    expect(code).toBe(0);
    expect(Date.now() - t0).toBeLessThan(5000);
  });

  it('throttles by the socket address and ignores X-Forwarded-For', async () => {
    const port = await freePort();
    const { ready } = start({ ...env, PORT: String(port) });
    await ready();
    const base = `http://127.0.0.1:${port}`;
    const bad = (i: number) =>
      fetch(`${base}/api/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: base, 'x-forwarded-for': `10.0.0.${i}` },
        body: JSON.stringify({ username: TEST_USER, password: 'wrong password!' }),
      });
    for (let i = 0; i < 5; i++) expect((await bad(i)).status).toBe(401);
    expect((await bad(99)).status).toBe(429);
  });

  it.each([
    ['missing password', { ...env, HARRIMAN_PASSWORD: '' }, /HARRIMAN_PASSWORD/],
    ['short password', { ...env, HARRIMAN_PASSWORD: 'tooshort' }, /HARRIMAN_PASSWORD/],
    ['missing username', { ...env, HARRIMAN_USERNAME: '' }, /HARRIMAN_USERNAME/],
    ['both secret forms', { ...env, ARR_MCP_TOKEN_FILE: '/x' }, /ARR_MCP_TOKEN/],
  ])('fails closed with a clear message: %s', async (_n, e, re) => {
    const { p, output } = start(e);
    const [code] = (await once(p, 'exit')) as [number | null];
    expect(code).toBe(1);
    expect(output()).toMatch(re);
    expect(output()).not.toMatch(/tooshort|arr-token-for-tests|correct horse/);
    expect(output()).not.toContain('listening');
  });
});
