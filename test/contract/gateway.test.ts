import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { McpCallError } from '../../src/core/mcp/errors.ts';
import { createGateway, type Gateway } from '../../src/core/mcp/gateway.ts';
import { ALLOWED_TOOLS } from '../../src/core/mcp/tools.ts';
import { startStack, type Stack } from '../fixtures/stack/stack.ts';

// These tests run a real arr-mcp container. If Docker is missing they FAIL (never skip silently).
beforeAll(() => {
  try {
    execFileSync('docker', ['info'], { stdio: 'ignore' });
  } catch {
    throw new Error('Docker is required for the contract tests (real arr-mcp container).');
  }
});

let stack: Stack;
let gw: Gateway;
beforeAll(async () => {
  stack = await startStack({ movies: 25 });
  gw = createGateway({ url: stack.url, token: stack.token, timeoutMs: 20_000, version: 'contract' });
});
afterAll(async () => {
  await gw?.close();
  await stack?.stop();
});

const fail = async (p: Promise<unknown>) => (await p.then(() => undefined, (e: unknown) => e)) as McpCallError;

describe('contract: real arr-mcp', () => {
  it('connects and lists the read tools', async () => {
    const tools = await gw.listTools();
    for (const t of ALLOWED_TOOLS) expect(tools, `tool ${t}`).toContain(t);
  });

  it('get_stack_health returns the documented shape with fences removed', async () => {
    const { data } = await gw.call('get_stack_health', {});
    const d = data as {
      services: { ok: boolean; service: string; latency_ms: number; version?: string }[];
      failures: { items: { service: string; source: string; type: string; message: string }[] };
      disks: { items: { freeSpace: number; totalSpace?: number; services: string[]; mounts: string[] }[] };
      scans: { service: string; lastCompleted?: string }[];
    };
    expect(d.services[0]).toMatchObject({ ok: true, service: 'radarr', version: '5.0.0' });
    expect(d.failures.items[0]).toMatchObject({ service: 'radarr', source: 'IndexerStatusCheck', type: 'warning' });
    expect(d.failures.items[0]!.message).toBe('Indexer Fixture Indexer is unavailable'); // unfenced
    expect(JSON.stringify(d)).not.toContain('<<untrusted');
    expect(d.disks.items[0]).toMatchObject({ freeSpace: 400_000_000_000, services: ['radarr'] });
    expect(d.scans[0]).toMatchObject({ service: 'radarr', lastCompleted: '2026-12-29T03:00:00Z' });
  });

  it('returns poster cards when the UI extension is declared (the 2026-07-28 contract)', async () => {
    const { data, cards } = await gw.call('get_library', { limit: 20 });
    expect((data as { total: number }).total).toBe(25);
    const c = cards as { view: string; items: { ref: { service: string; id: string }; ids?: { tmdb?: number }; poster?: string }[]; total: number };
    expect(c.view).toBe('grid');
    expect(c.items).toHaveLength(20); // at most 20 per result
    expect(c.items[0]!.poster).toMatch(/^https:\/\/image\.tmdb\.org\/t\/p\/w342\/fixture-poster-\d\d\.jpg$/);
  });

  it('control: WITHOUT the extension, 2026-07-28 sends no cards (proves the test above means something)', async () => {
    const bare = createGateway({ url: stack.url, token: stack.token, timeoutMs: 20_000, version: 'contract', declareUi: false });
    try {
      const { cards } = await bare.call('get_library', { limit: 20 });
      expect(cards).toBeUndefined();
    } finally {
      await bare.close();
    }
  });

  it('a tool failure comes back as tool_error, not a thrown protocol error', async () => {
    const e = await fail(gw.call('get_wanted', {})); // scope is required
    expect(e).toBeInstanceOf(McpCallError);
    expect(e.kind).toBe('tool_error');
    // The connection survives a tool error.
    await expect(gw.call('get_stack_health', {})).resolves.toBeDefined();
  });

  it('an unknown argument is refused by arr-mcp', async () => {
    expect((await fail(gw.call('get_queue', { definitely_not_an_argument: 1 }))).kind).toBe('tool_error');
  });

  it('a wrong token maps to arr_mcp_auth', async () => {
    const bad = createGateway({ url: stack.url, token: 'x'.repeat(48), timeoutMs: 20_000, version: 'contract' });
    expect((await fail(bad.call('get_stack_health', {}))).kind).toBe('arr_mcp_auth');
    await bad.close();
  });

  it('reports a service outage as an arr-mcp failure the panel can show, and recovers', async () => {
    stack.stub.setDown(true);
    const { data } = await gw.call('get_stack_health', {});
    const svc = (data as { services: { ok: boolean; error?: { kind: string; detail: string } }[] }).services[0]!;
    expect(svc.ok).toBe(false);
    expect(svc.error?.kind).toBeTruthy();
    stack.stub.setDown(false);
    const again = (await gw.call('get_stack_health', {})).data as { services: { ok: boolean }[] };
    expect(again.services[0]!.ok).toBe(true);
  });
});

describe('contract: allowed_hosts', () => {
  it('a Host that is not listed gives arr_mcp_forbidden', async () => {
    const locked = await startStack({ allowedHosts: ['harriman.example'] });
    try {
      const g = createGateway({ url: locked.url, token: locked.token, timeoutMs: 20_000, version: 'contract' });
      const e = await fail(g.call('get_stack_health', {}));
      expect(e.kind).toBe('arr_mcp_forbidden');
      expect(e.message).toMatch(/allowed_hosts/);
      await g.close();
    } finally {
      await locked.stop();
    }
  });
});

describe('tool errors never forward upstream text', () => {
  it('shows a fixed message, not arr-mcp\'s wording', async () => {
    const gw = createGateway({ url: stack.url, token: stack.token, timeoutMs: 5000, version: 'test' });
    const e = await gw.call('get_queue', { definitely_not_an_argument: 1 }).then(() => undefined, (x: unknown) => x as McpCallError);
    expect(e?.kind).toBe('tool_error');
    expect(e?.message).not.toMatch(/definitely_not_an_argument|unknown|unrecognized/i);
    await gw.close();
  });
});
