/// <reference types="@cloudflare/vitest-plugin/types" />
import { env } from 'cloudflare:workers';
import { evictDurableObject, runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { LRU_MAX } from '../../src/core/store/types.ts';
import { SqliteSnapshotStore } from '../../src/platform/worker/sqliteSnapshotStore.ts';
import type { StackObject } from '../../src/platform/worker/stackObject.ts';

let n = 0;
const stub = () => (env as unknown as { STACK: DurableObjectNamespace<StackObject> }).STACK.getByName(`snap-${++n}`);
const snap = (data: unknown, at = 1000) => ({ data, degraded: ['radarr/hd'], fetchedAt: at });

describe('SqliteSnapshotStore (real SQLite in workerd)', () => {
  it('round-trips data, degraded and fetchedAt', async () => {
    await runInDurableObject(stub(), async (_i: unknown, state: DurableObjectState) => {
      const store = new SqliteSnapshotStore(state.storage.sql);
      await store.put('health', snap({ a: [1, 2], b: 'x' }, 42));
      expect(await store.get('health')).toEqual({ data: { a: [1, 2], b: 'x' }, degraded: ['radarr/hd'], fetchedAt: 42 });
      expect(await store.get('nope')).toBeUndefined();
    });
  });

  it('a snapshot survives the Durable Object being evicted and restarted', async () => {
    const s = stub();
    await runInDurableObject(s, (_i: unknown, state: DurableObjectState) => new SqliteSnapshotStore(state.storage.sql).put('queue', snap({ rows: 3 }, 7)));
    await evictDurableObject(s);
    await runInDurableObject(s, async (_i: unknown, state: DurableObjectState) => {
      expect(await new SqliteSnapshotStore(state.storage.sql).get('queue')).toMatchObject({ data: { rows: 3 }, fetchedAt: 7 });
    });
  });

  it(`keeps ${LRU_MAX} library/details entries, evicts the least recently used, never the fixed panels`, async () => {
    await runInDurableObject(stub(), async (_i: unknown, state: DurableObjectState) => {
      const store = new SqliteSnapshotStore(state.storage.sql);
      await store.put('health', snap('h'));
      for (let i = 0; i < LRU_MAX; i++) await store.put(`library:${i}`, snap(i));
      await store.get('library:0'); // touch the oldest
      await store.put('details:new', snap('d'));
      expect(await store.get('health')).toBeDefined();
      expect(await store.get('library:0')).toBeDefined(); // recently used: kept
      expect(await store.get('library:1')).toBeUndefined(); // least recently used: evicted
      expect(await store.get('details:new')).toBeDefined();
    });
  });

  it('an unreadable row is treated as never fetched, not a crash', async () => {
    await runInDurableObject(stub(), async (_i: unknown, state: DurableObjectState) => {
      const store = new SqliteSnapshotStore(state.storage.sql);
      state.storage.sql.exec("INSERT INTO snapshots (key, data, degraded, fetched_at, dynamic, used) VALUES ('bad', '{not json', '[]', 1, 0, 1)");
      expect(await store.get('bad')).toBeUndefined();
    });
  });
});
