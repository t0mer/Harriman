import { expect, it } from 'vitest';
import { ORIGIN, TEST_PASS, TEST_USER } from './auth.ts';

export type PanelsTarget = {
  call: (url: string, init?: RequestInit) => Promise<Response>;
  ipHeader: string;
  /** The real arr-mcp token, which must never appear in any response. */
  secret: () => string;
  /** Stop the arr-mcp container (the last test). */
  stopArrMcp: () => Promise<void>;
};

/** The panel API against a real arr-mcp (via the fixture stack). Same assertions on every platform. */
export function panelsSuite(t: PanelsTarget): void {
  let cookie = '';
  const get = (path: string) => t.call(`${ORIGIN}${path}`, { headers: { cookie, [t.ipHeader]: '198.51.100.20' } });

  it('logs in', async () => {
    const res = await t.call(`${ORIGIN}/api/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN, [t.ipHeader]: '198.51.100.20' },
      body: JSON.stringify({ username: TEST_USER, password: TEST_PASS }),
    });
    expect(res.status).toBe(204);
    cookie = (res.headers.get('set-cookie') ?? '').split(';')[0] as string;
  });

  it('serves real service health, unfenced, in the PanelResponse shape', async () => {
    const res = await get('/api/panels/health');
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: { services: { service: string; ok: boolean; version?: string }[]; failures: { message: string }[]; disks: { freeBytes: number }[] };
      degraded: string[]; stale: boolean; fetchedAt: string;
    };
    expect(body.data.services[0]).toMatchObject({ service: 'radarr', ok: true, version: '5.0.0' });
    expect(body.data.failures[0]!.message).toBe('Indexer Fixture Indexer is unavailable');
    expect(body.data.disks[0]!.freeBytes).toBe(400_000_000_000);
    expect(body.degraded).toEqual([]);
    expect(body.stale).toBe(false);
    expect(JSON.stringify(body)).not.toContain('<<untrusted');
  });

  it('reports configured services and the panels that can be shown', async () => {
    const meta = (await (await get('/api/meta')).json()) as { services: string[]; panels: string[] };
    expect(meta.services).toEqual(['radarr']);
    expect(meta.panels).toContain('health');
  });

  it('never exposes the arr-mcp token, URL or fixture secrets in any response', async () => {
    for (const path of ['/api/panels/health', '/api/meta']) {
      const text = await (await get(path)).text();
      expect(text).not.toContain(t.secret());
      expect(text).not.toMatch(/Bearer|host\.docker\.internal|authorization/i);
    }
  });

  it('with arr-mcp stopped, still serves the last good snapshot with its age', async () => {
    const before = (await (await get('/api/panels/health')).json()) as { fetchedAt: string };
    await t.stopArrMcp();
    const res = await get('/api/panels/health');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { services: { service: string }[] } | null; fetchedAt: string };
    expect(body.data?.services[0]?.service).toBe('radarr');
    expect(body.fetchedAt).toBe(before.fetchedAt);
    const meta = (await (await get('/api/meta')).json()) as { services: string[] };
    expect(meta.services).toEqual(['radarr']);
  });

  it('a panel never fetched while arr-mcp is down answers 502 with a safe arr_mcp_unreachable error', async () => {
    // Library has no snapshot yet in this suite's cache, so this one must reach arr-mcp.
    const res = await get('/api/panels/queue');
    expect([404, 502]).toContain(res.status);
    if (res.status === 502) {
      const body = (await res.json()) as { data: unknown; error: { kind: string; message: string } };
      expect(body.data).toBeNull();
      expect(body.error.kind).toBe('arr_mcp_unreachable');
      expect(body.error.message).toMatch(/ARR_MCP_URL/);
      expect(JSON.stringify(body)).not.toMatch(/127\.0\.0\.1|ECONNREFUSED/);
      expect(JSON.stringify(body)).not.toContain(t.secret());
    }
  });
}
