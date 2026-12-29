import { describe, expect, it } from 'vitest';
import { McpCallError } from '../../src/core/mcp/errors.ts';
import type { Gateway } from '../../src/core/mcp/gateway.ts';
import { ORIGIN, TEST_PASS, TEST_USER } from '../shared/auth.ts';
import { makeApp } from './testApp.ts';

const healthResult = {
  services: [{ ok: true, service: 'radarr', latency_ms: 12, version: '5.0.0' }, { ok: true, service: 'plex', latency_ms: 20 }],
  failures: { items: [], total: 0, returned: 0, offset: 0 },
  disks: { items: [], total: 0, returned: 0, offset: 0 },
  scans: [],
};
const gateway = (impl: Gateway['call']): Gateway => ({ call: impl, listTools: async () => [], close: async () => {} });

async function signedIn(over: Parameters<typeof makeApp>[0]) {
  const { app } = makeApp(over);
  const res = await app.request(`${ORIGIN}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-test-ip': '198.51.100.5' },
    body: JSON.stringify({ username: TEST_USER, password: TEST_PASS }),
  });
  const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0] as string;
  return (path: string) => app.request(`${ORIGIN}${path}`, { headers: { cookie } });
}

describe('GET /api/panels/:id', () => {
  it('returns the health panel in the PanelResponse shape', async () => {
    const get = await signedIn({ gateway: gateway(async () => ({ data: healthResult })) });
    const res = await get('/api/panels/health');
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ stale: false, degraded: [], data: { services: [{ service: 'radarr', ok: true }, { service: 'plex', ok: true }] } });
    expect(typeof body['fetchedAt']).toBe('string');
    expect(new Date(body['fetchedAt'] as string).toISOString()).toBe(body['fetchedAt']);
    expect(body).not.toHaveProperty('error');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('answers 404 for an unknown panel and for library/details, which have their own routes', async () => {
    const get = await signedIn({ gateway: gateway(async () => ({ data: healthResult })) });
    for (const id of ['nope', 'library', 'details', '__proto__', 'constructor']) {
      expect((await get(`/api/panels/${id}`)).status, id).toBe(404);
    }
  });

  it.each([
    ['arr_mcp_unreachable', 502], ['arr_mcp_auth', 502], ['arr_mcp_forbidden', 502], ['timeout', 502], ['tool_error', 502], ['bad_response', 502],
  ] as const)('a %s failure with no cached data answers %i with an error body and no data', async (kind, status) => {
    const get = await signedIn({ gateway: gateway(async () => { throw new McpCallError(kind, `message for ${kind}`); }) });
    const res = await get('/api/panels/health');
    expect(res.status).toBe(status);
    expect(await res.json()).toMatchObject({ data: null, fetchedAt: null, stale: false, error: { kind, message: `message for ${kind}` } });
  });

  it('turns an unexpected exception into bad_response without leaking its message', async () => {
    const get = await signedIn({ gateway: gateway(async () => { throw new Error('boom with Bearer abc-secret'); }) });
    const res = await get('/api/panels/health');
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(text).toContain('bad_response');
    expect(text).not.toMatch(/abc-secret|boom/);
  });

  it('a malformed health payload is bad_response, not a crash', async () => {
    const get = await signedIn({ gateway: gateway(async () => ({ data: { nope: 1 } })) });
    const res = await get('/api/panels/health');
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: { kind: 'bad_response' } });
  });

  it('requires a session', async () => {
    const { app } = makeApp({ gateway: gateway(async () => ({ data: healthResult })) });
    expect((await app.request(`${ORIGIN}/api/panels/health`)).status).toBe(401);
  });
});

describe('GET /api/meta', () => {
  it('lists configured services from the health panel and the panels that can be shown', async () => {
    const get = await signedIn({ gateway: gateway(async () => ({ data: healthResult })) });
    const body = (await (await get('/api/meta')).json()) as { services: string[]; panels: string[] };
    expect(body.services).toEqual(['radarr', 'plex']);
    expect(body.panels).toContain('health');
  });
  it('still answers when arr-mcp is down, with no services and only the always-visible panels', async () => {
    const get = await signedIn({ gateway: gateway(async () => { throw new McpCallError('arr_mcp_unreachable', 'down'); }) });
    const res = await get('/api/meta');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { services: string[]; panels: string[] };
    expect(body.services).toEqual([]);
    expect(body.panels).toContain('health');
  });
});

describe('library and details routes', () => {
  it('require a session and never reach arr-mcp without one', async () => {
    let calls = 0;
    const { app } = makeApp({ gateway: gateway(async () => { calls++; return { data: {} }; }) });
    for (const p of ['/api/library', '/api/details/radarr/1']) expect((await app.request(`${ORIGIN}${p}`)).status).toBe(401);
    expect(calls).toBe(0);
  });
  it('answer 400 for bad input without calling arr-mcp', async () => {
    let calls = 0;
    const get = await signedIn({ gateway: gateway(async () => { calls++; return { data: {} }; }) });
    for (const p of ['/api/library?kind=x', '/api/library?title=a', '/api/details/Radarr/1']) {
      expect((await get(p)).status, p).toBe(400);
    }
    // The URL parser collapses %2E%2E into `..`, so this never matches a route at all.
    expect((await get('/api/details/radarr/%2E%2E')).status).toBe(404);
    expect(calls).toBe(0);
  });
  it('the same library query is fetched once, then served from the cache', async () => {
    let calls = 0;
    const get = await signedIn({ gateway: gateway(async () => { calls++; return { data: { items: [], total: 0, returned: 0, offset: 0, degraded: [] } }; }) });
    for (let i = 0; i < 3; i++) expect((await get('/api/library?genre=Drama&kind=movie')).status).toBe(200);
    expect((await get('/api/library?kind=movie&genre=Drama&offset=0')).status).toBe(200);
    expect(calls).toBe(1);
  });
});
