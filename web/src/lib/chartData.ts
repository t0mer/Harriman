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

export type GapRow = { service: string; missing: number; upgradable: number };

const count = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : 0);

/** Missing and upgradable per service, from the `counts` arr-mcp reports with each list. */
export function gapsByService(missing: Record<string, unknown> | undefined, upgradable: Record<string, unknown> | undefined): { rows: GapRow[]; max: number; missing: number; upgradable: number } {
  const names = new Set([...Object.keys(missing ?? {}), ...Object.keys(upgradable ?? {})]);
  const rows = [...names]
    .map((service): GapRow => ({ service, missing: count(missing?.[service]), upgradable: count(upgradable?.[service]) }))
    .filter((r) => r.missing + r.upgradable > 0)
    .sort((a, b) => b.missing + b.upgradable - (a.missing + a.upgradable) || a.service.localeCompare(b.service));
  return { rows, max: Math.max(0, ...rows.flatMap((r) => [r.missing, r.upgradable])), missing: rows.reduce((n, r) => n + r.missing, 0), upgradable: rows.reduce((n, r) => n + r.upgradable, 0) };
}

export type RequestStatusKey = 'pending' | 'approved' | 'declined' | 'failed' | 'completed' | 'unknown';
const REQUEST_ORDER: RequestStatusKey[] = ['pending', 'approved', 'declined', 'failed', 'completed', 'unknown'];
const REQUEST_LABEL: Record<RequestStatusKey, string> = { pending: 'Pending', approved: 'Approved', declined: 'Declined', failed: 'Failed', completed: 'Completed', unknown: 'Unknown' };

export function requestsByStatus(items: { status: string }[]): { total: number; groups: { key: RequestStatusKey; label: string; count: number }[] } {
  const counts = new Map<RequestStatusKey, number>();
  for (const r of items) {
    const k = (REQUEST_ORDER as string[]).includes(r.status) ? (r.status as RequestStatusKey) : 'unknown';
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return { total: items.length, groups: REQUEST_ORDER.filter((k) => counts.has(k)).map((k) => ({ key: k, label: REQUEST_LABEL[k], count: counts.get(k) ?? 0 })) };
}
