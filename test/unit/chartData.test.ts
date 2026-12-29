import { describe, expect, it } from 'vitest';
import { addDays, calendarBuckets, diskUsage, queueSummary } from '../../web/src/lib/chartData.ts';

describe('addDays', () => {
  it.each([['2026-12-30', 1, '2026-12-31'], ['2026-12-31', 1, '2027-01-01'], ['2028-02-28', 1, '2028-02-29'], ['2026-03-01', -1, '2026-02-28'], ['2026-12-30', 0, '2026-12-30']])('%s %i -> %s', (k, n, out) => {
    expect(addDays(k, n)).toBe(out);
  });
});

describe('diskUsage', () => {
  it('computes used and level from free and total bytes', () => {
    expect(diskUsage({ freeBytes: 500, totalBytes: 1000 })).toMatchObject({ usedBytes: 500, usedPct: 50, level: 'ok' });
    expect(diskUsage({ freeBytes: 200, totalBytes: 1000 })).toMatchObject({ usedPct: 80, level: 'warn' });
    expect(diskUsage({ freeBytes: 50, totalBytes: 1000 })).toMatchObject({ usedPct: 95, level: 'bad' });
  });
  it('has nothing to chart without a total, and clamps nonsense', () => {
    expect(diskUsage({ freeBytes: 5 })).toBeUndefined();
    expect(diskUsage({ freeBytes: 5, totalBytes: 0 })).toBeUndefined();
    expect(diskUsage({ freeBytes: 2000, totalBytes: 1000 })).toMatchObject({ usedBytes: 0, usedPct: 0 });
    expect(diskUsage({ freeBytes: -5, totalBytes: 1000 })).toMatchObject({ usedPct: 100 });
  });
});

const q = (status: string, size?: number, rem?: number, err?: string) => ({ service: 'radarr', id: status + size, title: 't', status, sizeBytes: size, remainingBytes: rem, errorMessage: err });

describe('queueSummary', () => {
  it('groups by state in a fixed order, and counts only non-empty groups', () => {
    const s = queueSummary([q('downloading'), q('downloading'), q('paused'), q('queued'), q('completed', undefined, undefined, 'boom'), q('weird')]);
    expect(s.groups.map((g) => [g.key, g.count])).toEqual([['downloading', 2], ['queued', 1], ['paused', 1], ['failed', 1], ['other', 1]]);
    expect(s.total).toBe(6);
  });
  it('treats an error message or failed status as failed', () => {
    expect(queueSummary([q('failed')]).groups[0]?.key).toBe('failed');
    expect(queueSummary([q('downloading', 10, 5, 'x')]).groups[0]?.key).toBe('failed');
  });
  it('sums size and progress only over rows that report both', () => {
    const s = queueSummary([q('downloading', 1000, 250), q('downloading', 1000, 750), q('queued'), q('downloading', 500)]);
    expect(s).toMatchObject({ sizeBytes: 2000, remainingBytes: 1000, progressPct: 50 });
  });
  it('has no progress when nothing reports a size', () => {
    expect(queueSummary([q('queued')]).progressPct).toBeUndefined();
    expect(queueSummary([]).total).toBe(0);
  });
});

const c = (date: string, kind: 'movie' | 'episode' | 'album') => ({ service: 's', id: date + kind, title: 't', kind, date, hasFile: false });

describe('calendarBuckets', () => {
  it('returns one bucket per day from today, split by kind', () => {
    const b = calendarBuckets([c('2026-12-30', 'movie'), c('2026-12-30', 'episode'), c('2026-12-30', 'episode'), c('2026-12-31', 'album')], '2026-12-30', 14);
    expect(b).toHaveLength(14);
    expect(b[0]).toMatchObject({ key: '2026-12-30', movie: 1, episode: 2, album: 0, total: 3 });
    expect(b[1]).toMatchObject({ key: '2026-12-31', album: 1, total: 1 });
    expect(b[13]?.key).toBe('2027-01-12');
  });
  it('ignores items outside the window and unparseable dates', () => {
    const b = calendarBuckets([c('2026-12-29', 'movie'), c('2027-01-13', 'movie'), c('nope', 'movie')], '2026-12-30', 14);
    expect(b.reduce((n, d) => n + d.total, 0)).toBe(0);
  });
  it('keeps a date without a time on its own day and puts an instant on the local day', () => {
    const b = calendarBuckets([c('2026-12-31', 'movie')], '2026-12-30', 3);
    expect(b[1]?.movie).toBe(1);
  });
});

import { gapsByService, requestsByStatus } from '../../web/src/lib/chartData.ts';

describe('gapsByService', () => {
  it('merges the two count maps per service, biggest first, dropping services with nothing', () => {
    const r = gapsByService({ lidarr: 3, 'radarr/Kids': 0, 'radarr/Parents': 1, 'sonarr/Parents': 7 }, { 'sonarr/Parents': 2, 'radarr/Kids': 0, lidarr: 0 });
    expect(r.rows).toEqual([
      { service: 'sonarr/Parents', missing: 7, upgradable: 2 },
      { service: 'lidarr', missing: 3, upgradable: 0 },
      { service: 'radarr/Parents', missing: 1, upgradable: 0 },
    ]);
    expect(r.max).toBe(7);
    expect(r.missing).toBe(11);
    expect(r.upgradable).toBe(2);
  });
  it('copes with missing maps and non-numbers', () => {
    expect(gapsByService(undefined, undefined)).toEqual({ rows: [], max: 0, missing: 0, upgradable: 0 });
    expect(gapsByService({ a: 'x' as never, b: -2, c: 1.5, d: 4 }, undefined).rows).toEqual([{ service: 'd', missing: 4, upgradable: 0 }]);
  });
});

describe('requestsByStatus', () => {
  const r = (status: string) => ({ status });
  it('counts by status in a fixed order and keeps only the ones that occur', () => {
    const s = requestsByStatus([r('completed'), r('pending'), r('pending'), r('failed'), r('weird'), r('approved')]);
    expect(s.groups.map((g) => [g.key, g.count])).toEqual([['pending', 2], ['approved', 1], ['failed', 1], ['completed', 1], ['unknown', 1]]);
    expect(s.total).toBe(6);
  });
  it('is empty for no requests', () => {
    expect(requestsByStatus([])).toEqual({ total: 0, groups: [] });
  });
});
