import { MESSAGES, McpCallError } from '../mcp/errors.ts';
import type { ErrorKind } from '../../shared/types.ts';
import type { Snapshot, SnapshotStore } from './types.ts';

export type FetchResult = { data: unknown; degraded: string[] };
export type Fetcher = () => Promise<FetchResult>;

export type Entry = {
  data: unknown;
  degraded: string[];
  fetchedAt: number | null;
  stale: boolean;
  error?: { kind: ErrorKind; message: string };
};

export type RefresherOptions = {
  store: SnapshotStore;
  now: () => number;
  /** Keeps a background refresh alive after the response is sent (`ctx.waitUntil` on the Worker). */
  keepAlive?: (p: Promise<unknown>) => void;
  log: (event: Record<string, unknown>) => void;
  maxConcurrent?: number;
  /** A fetch that has not settled by then is abandoned, freeing its slot and single-flight key. */
  deadlineMs?: number;
};

type Outcome = { ok: true; snap: Snapshot } | { ok: false; error: { kind: ErrorKind; message: string } };

const BACKOFF_FIRST_MS = 5_000;
const BACKOFF_MAX_MS = 300_000;
const HARD_TTL_FACTOR = 10;
const BACKOFF_MAX_KEYS = 500;

const toError = (err: unknown): { kind: ErrorKind; message: string } =>
  err instanceof McpCallError ? { kind: err.kind, message: err.message } : { kind: 'bad_response', message: MESSAGES.bad };

/**
 * The one refresh rule set (CLAUDE.md §6), used by both platforms:
 *  - on demand only: nothing is fetched unless someone asks, so a closed dashboard costs nothing;
 *  - fresh: serve it; stale: serve it now and refresh in the background; empty: wait for the call;
 *  - older than 10x TTL: wait for the refresh instead of serving very old data;
 *  - single flight per key, at most `maxConcurrent` calls at once;
 *  - a failure never replaces good data; it backs off 5 s doubling to 5 min and resets on success.
 */
export function createRefresher(opts: RefresherOptions) {
  const { store, now, log } = opts;
  const maxConcurrent = opts.maxConcurrent ?? 4;
  const deadlineMs = opts.deadlineMs ?? 60_000;
  const inflight = new Map<string, Promise<Outcome>>();
  const backoff = new Map<string, { failures: number; nextAt: number; error: { kind: ErrorKind; message: string } }>();

  let running = 0;
  const waiting: (() => void)[] = [];
  const acquire = async () => {
    if (running < maxConcurrent) return void running++;
    await new Promise<void>((res) => waiting.push(res)); // the slot is handed over, `running` stays counted
  };
  const release = () => {
    const next = waiting.shift();
    if (next) next();
    else running--;
  };

  const refresh = (key: string, fetch: Fetcher): Promise<Outcome> => {
    const existing = inflight.get(key);
    if (existing) return existing;
    const p: Promise<Outcome> = (async (): Promise<Outcome> => {
      await acquire();
      try {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const r = await Promise.race([
          fetch(),
          new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new McpCallError('timeout', MESSAGES.timeout)), deadlineMs); }),
        ]).finally(() => clearTimeout(timer));
        const snap: Snapshot = { data: r.data, degraded: r.degraded, fetchedAt: now() };
        try {
          await store.put(key, snap);
        } catch {
          // arr-mcp answered fine; only the cache write failed. Serve the data, just uncached.
          log({ level: 'error', event: 'snapshot_write_failed', key: logKey(key) });
        }
        if (backoff.delete(key)) log({ level: 'info', event: 'refresh_recovered', key: logKey(key) });
        return { ok: true, snap };
      } catch (err) {
        const error = toError(err);
        const failures = (backoff.get(key)?.failures ?? 0) + 1;
        const delay = Math.min(BACKOFF_FIRST_MS * 2 ** (failures - 1), BACKOFF_MAX_MS);
        // Log once per state change (first failure), not on every retry.
        if (failures === 1) log({ level: 'warn', event: 'refresh_failed', key: logKey(key), kind: error.kind });
        backoff.delete(key);
        backoff.set(key, { failures, nextAt: now() + delay, error });
        // Keys can come from user input (library filters, details ids); never let this grow without bound.
        // Evict the oldest user-driven key first, so a flood of them cannot lift a fixed panel's throttle.
        while (backoff.size > BACKOFF_MAX_KEYS) {
          const dynamic = [...backoff.keys()].find((k) => k.startsWith('library:') || k.startsWith('details:'));
          backoff.delete(dynamic ?? (backoff.keys().next().value as string));
        }
        return { ok: false, error };
      } finally {
        release();
      }
    })().finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  };

  const entry = (s: Snapshot, stale: boolean): Entry => ({ data: s.data, degraded: s.degraded, fetchedAt: s.fetchedAt, stale });
  const failed = (error: { kind: ErrorKind; message: string }): Entry => ({ data: null, degraded: [], fetchedAt: null, stale: false, error });

  return {
    backoffSize: () => backoff.size,
    async get(key: string, ttlMs: number, fetch: Fetcher): Promise<Entry> {
      const snap = await store.get(key);
      const age = snap ? now() - snap.fetchedAt : Infinity;
      if (snap && age < ttlMs) return entry(snap, false);

      const bo = backoff.get(key);
      const inBackoff = bo !== undefined && now() < bo.nextAt;

      if (!snap) {
        if (inBackoff) return failed(bo.error);
        const o = await refresh(key, fetch);
        return o.ok ? entry(o.snap, false) : failed(o.error);
      }
      // Stale snapshot. While backing off, arr-mcp is not called at all.
      if (inBackoff) return { ...entry(snap, true), error: bo.error };
      const p = refresh(key, fetch);
      opts.keepAlive?.(p);
      if (age > ttlMs * HARD_TTL_FACTOR) {
        const o = await p;
        return o.ok ? entry(o.snap, false) : { ...entry(snap, true), error: o.error };
      }
      return entry(snap, true);
    },
  };
}

// Library and details keys hold filter values; log only the kind of key.
const logKey = (key: string): string => key.split(':')[0] ?? key;
