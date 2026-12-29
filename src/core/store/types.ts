/** A server-side session. Only the SHA-256 of the session id is ever stored. */
export type SessionRecord = {
  hash: string;
  /** HMAC of the credentials in force at login; a mismatch invalidates the session. */
  tag: string;
  createdAt: number;
  expiresAt: number;
};

export const MAX_SESSIONS = 50;

export interface SessionStore {
  /** Insert a session. Keeps at most MAX_SESSIONS, evicting the oldest. */
  put(record: SessionRecord): Promise<void>;
  get(hash: string): Promise<SessionRecord | undefined>;
  delete(hash: string): Promise<void>;
}

export type ThrottleVerdict = { allowed: true } | { allowed: false; retryAfter: number };

/**
 * Login attempt limiter. `attempt` must be atomic (decide and record in one step), so a
 * concurrent burst cannot all pass a check before any failure is counted. Every allowed
 * attempt is recorded up front; a successful login gives its slot back with `release`.
 * Implementations: single synchronous section (memory) or one Durable Object call.
 */
export interface LoginThrottle {
  attempt(key: string, now: number): Promise<ThrottleVerdict>;
  release(key: string, now: number): Promise<void>;
}

/** The last good answer for a key. Errors never replace it. */
export type Snapshot = { data: unknown; degraded: string[]; fetchedAt: number };

export interface SnapshotStore {
  /** Reading a library/details entry marks it as recently used (LRU). */
  get(key: string): Promise<Snapshot | undefined>;
  /** Keeps at most LRU_MAX library/details/poster entries, evicting the least recently used. */
  put(key: string, snapshot: Snapshot): Promise<void>;
}

/** Library, details and poster keys are unbounded (one per filter combination or title), so they are an LRU. */
export const isDynamicKey = (key: string): boolean => key.startsWith('library:') || key.startsWith('details:') || key.startsWith('poster:');
export const LRU_MAX = 1000;
