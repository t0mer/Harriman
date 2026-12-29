import { LRU_MAX, isDynamicKey, type Snapshot, type SnapshotStore } from '../../core/store/types.ts';

type Sql = {
  exec<T extends Record<string, SqlStorageValue>>(query: string, ...bindings: unknown[]): { toArray(): T[] };
};
type Row = { data: string; degraded: string; fetched_at: number };

/**
 * Snapshots persisted in the Durable Object's SQLite, so an eviction does not lose the last good
 * data. Library and details entries are an LRU of LRU_MAX; the fixed panels are never evicted.
 */
export class SqliteSnapshotStore implements SnapshotStore {
  private tick = 0;

  constructor(private readonly sql: Sql) {
    sql.exec(`CREATE TABLE IF NOT EXISTS snapshots (
      key TEXT PRIMARY KEY, data TEXT NOT NULL, degraded TEXT NOT NULL, fetched_at INTEGER NOT NULL,
      dynamic INTEGER NOT NULL, used INTEGER NOT NULL)`);
    this.tick = sql.exec<{ m: number | null }>('SELECT MAX(used) AS m FROM snapshots').toArray()[0]?.m ?? 0;
  }

  get(key: string): Promise<Snapshot | undefined> {
    const row = this.sql.exec<Row>('SELECT data, degraded, fetched_at FROM snapshots WHERE key = ?', key).toArray()[0];
    if (!row) return Promise.resolve(undefined);
    if (isDynamicKey(key)) this.sql.exec('UPDATE snapshots SET used = ? WHERE key = ?', ++this.tick, key);
    try {
      return Promise.resolve({ data: JSON.parse(row.data) as unknown, degraded: JSON.parse(row.degraded) as string[], fetchedAt: row.fetched_at });
    } catch {
      this.sql.exec('DELETE FROM snapshots WHERE key = ?', key); // unreadable: treat as never fetched
      return Promise.resolve(undefined);
    }
  }

  put(key: string, s: Snapshot): Promise<void> {
    this.sql.exec(
      'INSERT OR REPLACE INTO snapshots (key, data, degraded, fetched_at, dynamic, used) VALUES (?, ?, ?, ?, ?, ?)',
      key, JSON.stringify(s.data), JSON.stringify(s.degraded), s.fetchedAt, isDynamicKey(key) ? 1 : 0, ++this.tick,
    );
    this.sql.exec(
      'DELETE FROM snapshots WHERE key IN (SELECT key FROM snapshots WHERE dynamic = 1 ORDER BY used DESC LIMIT -1 OFFSET ?)',
      LRU_MAX,
    );
    return Promise.resolve();
  }
}
