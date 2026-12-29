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
