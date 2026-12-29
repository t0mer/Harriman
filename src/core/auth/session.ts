import { randomToken, sha256Hex } from './crypto.ts';
import type { SessionRecord, SessionStore } from '../store/types.ts';

const DAY_MS = 86_400_000;

export type SessionService = {
  /** Create a session; returns the raw id (only ever sent in the cookie). */
  create(now: number): Promise<{ id: string; maxAgeSeconds: number }>;
  /** True only for a known, unexpired session created under the current credentials. */
  validate(id: string | undefined, now: number): Promise<boolean>;
  destroy(id: string | undefined): Promise<void>;
};

export function createSessionService(store: SessionStore, tag: string, sessionDays: number): SessionService {
  return {
    async create(now) {
      const id = randomToken();
      await store.put({ hash: await sha256Hex(id), tag, createdAt: now, expiresAt: now + sessionDays * DAY_MS });
      return { id, maxAgeSeconds: sessionDays * 86_400 };
    },
    async validate(id, now) {
      if (!id || id.length > 100) return false;
      const hash = await sha256Hex(id);
      const rec: SessionRecord | undefined = await store.get(hash);
      if (!rec) return false;
      if (rec.expiresAt <= now) {
        await store.delete(hash);
        return false;
      }
      return rec.tag === tag;
    },
    async destroy(id) {
      if (id) await store.delete(await sha256Hex(id));
    },
  };
}

export function cookieName(secure: boolean): string {
  return secure ? '__Host-harriman' : 'harriman';
}
