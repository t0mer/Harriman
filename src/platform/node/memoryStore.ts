import { throttleDecision, PER_IP_WINDOW_MS } from '../../core/auth/throttle.ts';
import { LRU_MAX, MAX_SESSIONS, isDynamicKey, type LoginThrottle, type SessionRecord, type SessionStore, type Snapshot, type SnapshotStore, type ThrottleVerdict } from '../../core/store/types.ts';

export class MemorySessionStore implements SessionStore {
  private readonly sessions = new Map<string, SessionRecord>();

  put(record: SessionRecord): Promise<void> {
    this.sessions.set(record.hash, record);
    while (this.sessions.size > MAX_SESSIONS) {
      const oldest = [...this.sessions.values()].sort((a, b) => a.createdAt - b.createdAt)[0];
      if (!oldest) break;
      this.sessions.delete(oldest.hash);
    }
    return Promise.resolve();
  }
  get(hash: string): Promise<SessionRecord | undefined> {
    return Promise.resolve(this.sessions.get(hash));
  }
  delete(hash: string): Promise<void> {
    this.sessions.delete(hash);
    return Promise.resolve();
  }
}

export class MemoryLoginThrottle implements LoginThrottle {
  private readonly byKey = new Map<string, number[]>();
  private all: number[] = [];

  private prune(now: number): void {
    const cutoff = now - PER_IP_WINDOW_MS;
    this.all = this.all.filter((t) => t > cutoff);
    for (const [k, times] of this.byKey) {
      const live = times.filter((t) => t > cutoff);
      if (live.length) this.byKey.set(k, live);
      else this.byKey.delete(k);
    }
  }
  // Both methods run to completion synchronously, so there is no await between decide and record.
  attempt(key: string, now: number): Promise<ThrottleVerdict> {
    this.prune(now);
    const verdict = throttleDecision(this.byKey.get(key) ?? [], this.all, now);
    if (verdict.allowed) {
      this.byKey.set(key, [...(this.byKey.get(key) ?? []), now]);
      this.all.push(now);
    }
    return Promise.resolve(verdict);
  }
  release(key: string, now: number): Promise<void> {
    const own = this.byKey.get(key);
    const i = own?.lastIndexOf(now) ?? -1;
    if (own && i >= 0) own.splice(i, 1);
    const j = this.all.lastIndexOf(now);
    if (j >= 0) this.all.splice(j, 1);
    return Promise.resolve();
  }
}

export class MemorySnapshotStore implements SnapshotStore {
  private readonly entries = new Map<string, Snapshot>();

  get(key: string): Promise<Snapshot | undefined> {
    const snap = this.entries.get(key);
    if (snap && isDynamicKey(key)) {
      this.entries.delete(key); // re-insert: Map order is the recency order
      this.entries.set(key, snap);
    }
    return Promise.resolve(snap);
  }
  put(key: string, snapshot: Snapshot): Promise<void> {
    this.entries.delete(key);
    this.entries.set(key, snapshot);
    let dynamic = [...this.entries.keys()].filter(isDynamicKey);
    while (dynamic.length > LRU_MAX) {
      this.entries.delete(dynamic[0] as string);
      dynamic = dynamic.slice(1);
    }
    return Promise.resolve();
  }
}
