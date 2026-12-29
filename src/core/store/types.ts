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

export interface LoginThrottle {
  check(ip: string, now: number): Promise<ThrottleVerdict>;
  recordFailure(ip: string, now: number): Promise<void>;
}
