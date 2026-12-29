import type { CalendarRow, QueueRow } from '../../../src/shared/rows.ts';
import type { HealthData } from '../../../src/shared/types.ts';
import { localDayKey } from './format.ts';

/** Day arithmetic on YYYY-MM-DD keys, so no time zone can shift a calendar day. */
export function addDays(key: string, n: number): string {
  const t = new Date(Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10) + n));
  return t.toISOString().slice(0, 10);
}

export type DiskLevel = 'ok' | 'warn' | 'bad';
export type DiskUsage = { usedBytes: number; freeBytes: number; totalBytes: number; usedPct: number; level: DiskLevel };

/** Used and free space for one disk, or undefined when the total is unknown (nothing to chart). */
export function diskUsage(d: Pick<HealthData['disks'][number], 'freeBytes' | 'totalBytes'>): DiskUsage | undefined {
  const total = d.totalBytes;
  if (!total || total <= 0) return undefined;
  const free = Math.min(Math.max(d.freeBytes, 0), total);
  const usedPct = Math.round(((total - free) / total) * 100);
  return { usedBytes: total - free, freeBytes: free, totalBytes: total, usedPct, level: usedPct >= 90 ? 'bad' : usedPct >= 75 ? 'warn' : 'ok' };
}

export type QueueGroupKey = 'downloading' | 'queued' | 'paused' | 'failed' | 'other';
const ORDER: QueueGroupKey[] = ['downloading', 'queued', 'paused', 'failed', 'other'];
const LABEL: Record<QueueGroupKey, string> = { downloading: 'Downloading', queued: 'Queued', paused: 'Paused', failed: 'Failed', other: 'Other' };

const groupOf = (r: Pick<QueueRow, 'status' | 'errorMessage'>): QueueGroupKey => {
  if (r.errorMessage !== undefined || /fail|error/i.test(r.status)) return 'failed';
  if (/download/i.test(r.status)) return 'downloading';
  if (/queue|delay|wait/i.test(r.status)) return 'queued';
  if (/pause|stall/i.test(r.status)) return 'paused';
  return 'other';
};

export type QueueSummary = {
  total: number;
  groups: { key: QueueGroupKey; label: string; count: number }[];
  sizeBytes: number;
  remainingBytes: number;
  /** Undefined when no row reports both a size and what remains. */
  progressPct: number | undefined;
};

export function queueSummary(items: Pick<QueueRow, 'status' | 'errorMessage' | 'sizeBytes' | 'remainingBytes'>[]): QueueSummary {
  const counts = new Map<QueueGroupKey, number>();
  let size = 0;
  let remaining = 0;
  for (const r of items) {
    const g = groupOf(r);
    counts.set(g, (counts.get(g) ?? 0) + 1);
    if (r.sizeBytes !== undefined && r.remainingBytes !== undefined) {
      size += r.sizeBytes;
      remaining += Math.min(r.remainingBytes, r.sizeBytes);
    }
  }
  return {
    total: items.length,
    groups: ORDER.filter((k) => counts.has(k)).map((k) => ({ key: k, label: LABEL[k], count: counts.get(k) ?? 0 })),
    sizeBytes: size,
    remainingBytes: remaining,
    progressPct: size > 0 ? Math.round(((size - remaining) / size) * 100) : undefined,
  };
}

export type DayBucket = { key: string; movie: number; episode: number; album: number; total: number };

/** One bucket per day for `days` days starting today. Items outside the window are ignored. */
export function calendarBuckets(items: Pick<CalendarRow, 'date' | 'kind'>[], todayKey: string, days: number): DayBucket[] {
  const buckets = Array.from({ length: days }, (_, i): DayBucket => ({ key: addDays(todayKey, i), movie: 0, episode: 0, album: 0, total: 0 }));
  const byKey = new Map(buckets.map((b) => [b.key, b]));
  for (const i of items) {
    const k = localDayKey(i.date);
    const b = k ? byKey.get(k) : undefined;
    if (!b || (i.kind !== 'movie' && i.kind !== 'episode' && i.kind !== 'album')) continue;
    b[i.kind] += 1;
    b.total += 1;
  }
  return buckets;
}
