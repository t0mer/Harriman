import { describe, expect, it, vi } from 'vitest';
import { McpCallError } from '../../src/core/mcp/errors.ts';
import { createRefresher } from '../../src/core/store/refresh.ts';
import { LRU_MAX } from '../../src/core/store/types.ts';
import { MemorySnapshotStore } from '../../src/platform/node/memoryStore.ts';

const TTL = 60_000;
const ok = (data: unknown, degraded: string[] = []) => async () => ({ data, degraded });

function setup(over: Partial<Parameters<typeof createRefresher>[0]> = {}) {
  let now = 1_000_000;
  const store = new MemorySnapshotStore();
  const kept: Promise<unknown>[] = [];
  const r = createRefresher({ store, now: () => now, keepAlive: (p) => void kept.push(p), log: () => {}, ...over });
  return { r, store, kept, tick: (ms: number) => void (now += ms), now: () => now };
}
const settle = async (kept: Promise<unknown>[]) => void (await Promise.allSettled(kept.splice(0)));

describe('refresher: fresh, stale, empty', () => {
  it('waits for the call when empty, then serves fresh data without calling again', async () => {
    const { r, tick } = setup();
    const fetch = vi.fn(ok({ n: 1 }));
    const a = await r.get('health', TTL, fetch);
    expect(a).toMatchObject({ data: { n: 1 }, stale: false, degraded: [] });
    expect(a.fetchedAt).toBe(1_000_000);
    tick(TTL - 1);
    const b = await r.get('health', TTL, fetch);
    expect(b).toMatchObject({ data: { n: 1 }, stale: false });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('on a stale snapshot returns the old data at once and refreshes in the background', async () => {
    const { r, tick, kept } = setup();
    let n = 0;
    const fetch = vi.fn(async () => ({ data: { n: ++n }, degraded: [] }));
    await r.get('k', TTL, fetch);
    tick(TTL);
    const stale = await r.get('k', TTL, fetch);
    expect(stale).toMatchObject({ data: { n: 1 }, stale: true });
    expect(kept).toHaveLength(1); // kept alive with waitUntil
    await settle(kept);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(await r.get('k', TTL, fetch)).toMatchObject({ data: { n: 2 }, stale: false });
  });

  it('past 10x the TTL it waits for the refresh instead of serving very old data', async () => {
    const { r, tick } = setup();
    let n = 0;
    const fetch = vi.fn(async () => ({ data: { n: ++n }, degraded: [] }));
    await r.get('k', TTL, fetch);
    tick(TTL * 10 + 1);
    expect(await r.get('k', TTL, fetch)).toMatchObject({ data: { n: 2 }, stale: false });
  });

  it('carries degraded instances through', async () => {
    const { r } = setup();
    expect(await r.get('k', TTL, ok([], ['radarr/hd']))).toMatchObject({ degraded: ['radarr/hd'] });
  });
});

describe('refresher: single flight', () => {
  it('shares one call between concurrent requests for a key', async () => {
    const { r } = setup();
    let release!: () => void;
    const gate = new Promise<void>((res) => (release = res));
    const fetch = vi.fn(async () => { await gate; return { data: 1, degraded: [] }; });
    const all = Promise.all(Array.from({ length: 10 }, () => r.get('k', TTL, fetch)));
    release();
    const out = await all;
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(out.every((x) => x.data === 1)).toBe(true);
  });
});

describe('refresher: failures keep the last good snapshot', () => {
  const boom = (kind: 'timeout' | 'arr_mcp_unreachable' = 'arr_mcp_unreachable') => async () => { throw new McpCallError(kind, `message ${kind}`); };

  it('returns the old data with its fetchedAt and the error, never replacing good data with an error', async () => {
    const { r, tick, kept } = setup();
    await r.get('k', TTL, ok({ good: true }));
    tick(TTL * 2);
    await r.get('k', TTL, boom()); // background refresh fails
    await settle(kept);
    const res = await r.get('k', TTL, boom());
    expect(res).toMatchObject({ data: { good: true }, stale: true, fetchedAt: 1_000_000, error: { kind: 'arr_mcp_unreachable', message: 'message arr_mcp_unreachable' } });
  });

  it('with nothing cached, returns the error and no data', async () => {
    const { r } = setup();
    expect(await r.get('k', TTL, boom('timeout'))).toMatchObject({ data: null, fetchedAt: null, stale: false, error: { kind: 'timeout' } });
  });

  it('backs off 5 s, doubling to a 5 min cap, and resets on success', async () => {
    const { r, tick, kept } = setup();
    const fetch = vi.fn(boom());
    await r.get('k', TTL, fetch); // failure 1 -> wait 5 s
    expect(fetch).toHaveBeenCalledTimes(1);
    tick(4_999);
    await r.get('k', TTL, fetch);
    expect(fetch).toHaveBeenCalledTimes(1); // still backing off: arr-mcp is not called
    tick(1);
    await r.get('k', TTL, fetch); // failure 2 -> wait 10 s
    expect(fetch).toHaveBeenCalledTimes(2);
    tick(9_999);
    await r.get('k', TTL, fetch);
    expect(fetch).toHaveBeenCalledTimes(2);
    tick(1);
    await r.get('k', TTL, fetch); // failure 3 -> 20 s
    expect(fetch).toHaveBeenCalledTimes(3);
    // keep failing until the delay is capped
    for (let i = 0; i < 10; i++) {
      tick(300_000);
      await r.get('k', TTL, fetch);
    }
    const calls = fetch.mock.calls.length;
    tick(299_999);
    await r.get('k', TTL, fetch);
    expect(fetch.mock.calls.length).toBe(calls); // capped at 5 min, not growing further
    tick(1);
    const good = vi.fn(ok({ fine: true }));
    await r.get('k', TTL, good);
    await settle(kept);
    expect(await r.get('k', TTL, good)).toMatchObject({ data: { fine: true }, stale: false });
    expect(good).toHaveBeenCalledTimes(1);
  });

  it('a failed refresh past 10x the TTL still returns the old data with the error', async () => {
    const { r, tick } = setup();
    await r.get('k', TTL, ok({ old: true }));
    tick(TTL * 11);
    expect(await r.get('k', TTL, boom())).toMatchObject({ data: { old: true }, stale: true, error: { kind: 'arr_mcp_unreachable' } });
  });

  it('turns an unexpected exception into a generic bad_response without leaking its text', async () => {
    const { r } = setup();
    const res = await r.get('k', TTL, async () => { throw new Error('secret Bearer abc stack'); });
    expect(res.error?.kind).toBe('bad_response');
    expect(JSON.stringify(res)).not.toMatch(/secret|abc/);
  });
});

describe('refresher: concurrency and eviction', () => {
  it('never has more than 4 arr-mcp calls in flight', async () => {
    const { r } = setup();
    let inFlight = 0, peak = 0;
    const releases: (() => void)[] = [];
    const slow = () => async () => {
      inFlight++; peak = Math.max(peak, inFlight);
      await new Promise<void>((res) => releases.push(res));
      inFlight--;
      return { data: 1, degraded: [] };
    };
    const all = Promise.all(Array.from({ length: 10 }, (_, i) => r.get(`k${i}`, TTL, slow())));
    for (let i = 0; i < 40; i++) {
      await Promise.resolve();
      releases.splice(0).forEach((f) => f());
    }
    await all;
    expect(peak).toBe(4);
  });

  it('keeps at most LRU_MAX library/details/poster entries (LRU) and never evicts the fixed panels', async () => {
    const { r, store } = setup();
    await r.get('health', TTL, ok('h'));
    for (let i = 0; i < LRU_MAX + 5; i++) await r.get(`library:${i}`, TTL, ok(i));
    await r.get('details:x', TTL, ok('d'));
    expect(await store.get('health')).toBeDefined();
    expect(await store.get('library:0')).toBeUndefined(); // oldest evicted
    expect(await store.get(`library:${LRU_MAX + 4}`)).toBeDefined();
    // LRU_MAX + 5 library + 1 details entries, LRU_MAX kept
    let kept = 0;
    for (let i = 0; i < LRU_MAX + 5; i++) if (await store.get(`library:${i}`)) kept++;
    expect(kept + ((await store.get('details:x')) ? 1 : 0)).toBe(LRU_MAX);
  });

  it('recently used entries survive eviction', async () => {
    const { r, store, tick } = setup();
    for (let i = 0; i < LRU_MAX; i++) await r.get(`library:${i}`, TTL, ok(i));
    tick(1000);
    await r.get('library:0', TTL, ok(0)); // touch the oldest
    await r.get('library:new', TTL, ok('n'));
    expect(await store.get('library:0')).toBeDefined();
    expect(await store.get('library:1')).toBeUndefined();
  });
});

describe('refresher: hardening', () => {
  it('a fetch that never settles is cut off at the deadline and frees its slot and key', async () => {
    const { r } = setup({ deadlineMs: 20 });
    const hung = () => new Promise<never>(() => {});
    const res = await r.get('k', TTL, hung);
    expect(res.error?.kind).toBe('timeout');
    // The key is not stuck: a later call can fetch again once backoff allows (fake clock not advanced, so use another key).
    expect((await r.get('other', TTL, ok(1))).data).toBe(1);
  });

  it('four hung fetches do not block the rest forever', async () => {
    const { r } = setup({ deadlineMs: 20 });
    const hung = () => new Promise<never>(() => {});
    await Promise.all(['a', 'b', 'c', 'd'].map((k) => r.get(k, TTL, hung)));
    expect((await r.get('e', TTL, ok('fine'))).data).toBe('fine');
  });

  it('a failing snapshot write does not discard the data or count as an upstream failure', async () => {
    const store = new MemorySnapshotStore();
    store.put = () => Promise.reject(new Error('SQLITE_TOOBIG'));
    const { r } = setup({ store });
    const res = await r.get('k', TTL, ok({ big: true }));
    expect(res).toMatchObject({ data: { big: true }, stale: false });
    expect(res.error).toBeUndefined();
  });

  it('keeps the backoff map bounded when many different keys fail', async () => {
    const { r } = setup();
    const boom = async () => { throw new McpCallError('arr_mcp_unreachable', 'down'); };
    for (let i = 0; i < 1200; i++) await r.get(`details:x:${i}`, TTL, boom);
    expect(r.backoffSize()).toBeLessThanOrEqual(500);
  });

  it('a flood of dynamic keys never evicts the backoff of a fixed panel', async () => {
    const { r } = setup();
    const boom = async () => { throw new McpCallError('arr_mcp_unreachable', 'down'); };
    await r.get('health', TTL, boom);
    let calls = 0;
    const counting = async () => { calls++; throw new McpCallError('arr_mcp_unreachable', 'down'); };
    for (let i = 0; i < 1200; i++) await r.get(`details:x:${i}`, TTL, boom);
    await r.get('health', TTL, counting); // still backing off: arr-mcp is not called again
    expect(calls).toBe(0);
  });
});
