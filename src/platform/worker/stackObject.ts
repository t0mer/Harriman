import { DurableObject } from 'cloudflare:workers';
import { parseConfig } from '../../core/config.ts';
import { createDataApp } from '../../core/data.ts';
import { createLogger } from '../../core/log.ts';
import { gatewayFromConfig } from '../../core/mcp/gateway.ts';
import { createRefresher } from '../../core/store/refresh.ts';
import { SqliteSnapshotStore } from './sqliteSnapshotStore.ts';
import { PER_IP_WINDOW_MS, throttleDecision } from '../../core/auth/throttle.ts';
import { MAX_SESSIONS, type SessionRecord, type ThrottleVerdict } from '../../core/store/types.ts';

type SessionRow = { hash: string; tag: string; created_at: number; expires_at: number };

/**
 * The one Durable Object instance. Holds sessions and login-attempt counters in SQLite.
 * Every method is synchronous inside, so each RPC call is atomic (no awaits between
 * reading and writing), which is what `LoginThrottle.attempt` requires.
 */
export class StackObject extends DurableObject {
  private readonly sql = this.ctx.storage.sql;

  private data: { fetch(r: Request): Response | Promise<Response> } | undefined;
  private readonly vars: Record<string, string | undefined> = {};

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
    for (const [k, v] of Object.entries((env ?? {}) as Record<string, unknown>)) if (typeof v === 'string') this.vars[k] = v;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS sessions (
      hash TEXT PRIMARY KEY, tag TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS attempts (key TEXT NOT NULL, at INTEGER NOT NULL)`);
    this.sql.exec(`CREATE INDEX IF NOT EXISTS attempts_key ON attempts (key, at)`);
  }

  sessionPut(r: SessionRecord): void {
    this.sql.exec(
      'INSERT OR REPLACE INTO sessions (hash, tag, created_at, expires_at) VALUES (?, ?, ?, ?)',
      r.hash, r.tag, r.createdAt, r.expiresAt,
    );
    this.sql.exec(
      `DELETE FROM sessions WHERE hash IN (SELECT hash FROM sessions ORDER BY created_at DESC LIMIT -1 OFFSET ?)`,
      MAX_SESSIONS,
    );
  }

  sessionGet(hash: string): SessionRecord | undefined {
    const row = this.sql.exec<SessionRow>('SELECT * FROM sessions WHERE hash = ?', hash).toArray()[0];
    return row && { hash: row.hash, tag: row.tag, createdAt: row.created_at, expiresAt: row.expires_at };
  }

  sessionDelete(hash: string): void {
    this.sql.exec('DELETE FROM sessions WHERE hash = ?', hash);
  }

  attempt(key: string, now: number): ThrottleVerdict {
    this.sql.exec('DELETE FROM attempts WHERE at <= ?', now - PER_IP_WINDOW_MS);
    const own = this.sql.exec<{ at: number }>('SELECT at FROM attempts WHERE key = ?', key).toArray().map((r) => r.at);
    const all = this.sql.exec<{ at: number }>('SELECT at FROM attempts').toArray().map((r) => r.at);
    const verdict = throttleDecision(own, all, now);
    if (verdict.allowed) this.sql.exec('INSERT INTO attempts (key, at) VALUES (?, ?)', key, now);
    return verdict;
  }

  release(key: string, now: number): void {
    this.sql.exec(
      'DELETE FROM attempts WHERE rowid = (SELECT rowid FROM attempts WHERE key = ? AND at = ? LIMIT 1)',
      key, now,
    );
  }

  /**
   * The authenticated data routes. The cache, the single-flight map and the arr-mcp client all
   * live in this one instance. The Worker only forwards requests here after checking the session.
   */
  fetch(request: Request): Response | Promise<Response> {
    if (!this.data) {
      const config = parseConfig(this.vars);
      const version = this.vars['HARRIMAN_VERSION'] ?? 'dev';
      const log = createLogger(config.LOG_LEVEL, console.log);
      this.data = createDataApp({
        config,
        gateway: gatewayFromConfig(config, version),
        refresher: createRefresher({
          store: new SqliteSnapshotStore(this.sql),
          now: Date.now,
          log,
          keepAlive: (p) => this.ctx.waitUntil(p),
        }),
        version,
        log,
        now: Date.now,
      });
    }
    return this.data.fetch(request);
  }
}
