import { throttleDecision, PER_IP_WINDOW_MS } from '../../core/auth/throttle.ts';
import { MAX_SESSIONS, type LoginThrottle, type SessionRecord, type SessionStore } from '../../core/store/types.ts';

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
  private readonly byIp = new Map<string, number[]>();
  private all: number[] = [];

  private prune(now: number): void {
    const cutoff = now - PER_IP_WINDOW_MS;
    this.all = this.all.filter((t) => t > cutoff);
    for (const [ip, times] of this.byIp) {
      const live = times.filter((t) => t > cutoff);
      if (live.length) this.byIp.set(ip, live);
      else this.byIp.delete(ip);
    }
  }
  check(ip: string, now: number) {
    this.prune(now);
    return Promise.resolve(throttleDecision(this.byIp.get(ip) ?? [], this.all, now));
  }
  recordFailure(ip: string, now: number): Promise<void> {
    this.prune(now);
    this.byIp.set(ip, [...(this.byIp.get(ip) ?? []), now]);
    this.all.push(now);
    return Promise.resolve();
  }
}
