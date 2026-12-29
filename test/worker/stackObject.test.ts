import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { PER_IP_MAX } from '../../src/core/auth/throttle.ts';
import { MAX_SESSIONS } from '../../src/core/store/types.ts';
import type { StackObject } from '../../src/platform/worker/stackObject.ts';

// A fresh instance per test: Durable Object state outlives a single test.
let n = 0;
const stub = () => (env as unknown as { STACK: DurableObjectNamespace<StackObject> }).STACK.getByName(`test-${++n}`);
const rec = (n: number) => ({ hash: `h${String(n).padStart(4, '0')}`, tag: 't', createdAt: 1000 + n, expiresAt: 9e12 });

describe('StackObject (the real SQLite paths)', () => {
  it(`keeps the ${MAX_SESSIONS} newest sessions and evicts the oldest`, async () => {
    const s = stub();
    for (let i = 0; i < MAX_SESSIONS + 5; i++) await s.sessionPut(rec(i));
    for (let i = 0; i < 5; i++) expect(await s.sessionGet(rec(i).hash), `old ${i} evicted`).toBeUndefined();
    for (let i = 5; i < MAX_SESSIONS + 5; i++) expect(await s.sessionGet(rec(i).hash), `new ${i} kept`).toBeDefined();
  });
  it('round-trips and deletes a session', async () => {
    const s = stub();
    await s.sessionPut(rec(1));
    expect(await s.sessionGet(rec(1).hash)).toEqual(rec(1));
    await s.sessionDelete(rec(1).hash);
    expect(await s.sessionGet(rec(1).hash)).toBeUndefined();
  });
  it('lets exactly the limit through when a burst arrives concurrently', async () => {
    const s = stub();
    const verdicts = await Promise.all(Array.from({ length: 25 }, () => s.attempt('203.0.113.9', 5_000_000)));
    expect(verdicts.filter((v) => v.allowed)).toHaveLength(PER_IP_MAX);
    expect((await s.attempt('203.0.113.10', 5_000_000)).allowed).toBe(true);
  });
  it('gives a slot back on release and frees the window after 15 minutes', async () => {
    const s = stub();
    for (let i = 0; i < 30; i++) {
      expect((await s.attempt('198.51.100.1', 6_000_000)).allowed).toBe(true);
      await s.release('198.51.100.1', 6_000_000);
    }
    for (let i = 0; i < PER_IP_MAX; i++) await s.attempt('198.51.100.2', 7_000_000);
    expect((await s.attempt('198.51.100.2', 7_000_001)).allowed).toBe(false);
    expect((await s.attempt('198.51.100.2', 7_000_000 + 15 * 60_000)).allowed).toBe(true);
  });
});
