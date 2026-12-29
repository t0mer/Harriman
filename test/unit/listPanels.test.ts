import { describe, expect, it, vi } from 'vitest';
import { PANELS, visiblePanels } from '../../src/core/panels/index.ts';
import { ALLOWED_TOOLS } from '../../src/core/mcp/tools.ts';
import type { ListData } from '../../src/shared/rows.ts';

const env = (items: unknown[], over: Record<string, unknown> = {}) => ({ items, total: items.length, returned: items.length, offset: 0, degraded: [], ...over });
const map = (id: keyof typeof PANELS, raw: unknown, onDrop = vi.fn()) => (PANELS[id] as unknown as { map(r: unknown, d: (x: string) => void): { data: ListData<Record<string, unknown>>; degraded: string[] } }).map(raw, onDrop);

describe('panel table (CLAUDE.md section 5)', () => {
  const table: [keyof typeof PANELS, string, Record<string, unknown>, number][] = [
    ['health', 'get_stack_health', {}, 60_000],
    ['queue', 'get_queue', { limit: 100 }, 10_000],
    ['playing', 'get_playback', { scope: 'active' }, 15_000],
    ['next-up', 'get_playback', { scope: 'next_up' }, 300_000],
    ['calendar', 'get_calendar', { days_back: 2, days_ahead: 14, limit: 200 }, 900_000],
    ['requests', 'get_requests', { limit: 50 }, 120_000],
    ['history', 'get_history', { limit: 50 }, 120_000],
    ['missing', 'get_wanted', { scope: 'missing' }, 1_800_000],
    ['upgradable', 'get_wanted', { scope: 'upgradable' }, 1_800_000],
    ['indexers', 'get_indexers', {}, 300_000],
    ['subtitles', 'get_subtitles', {}, 1_800_000],
  ];
  it.each(table)('%s -> %s %j, ttl %i', (id, tool, args, ttl) => {
    const p = PANELS[id];
    expect(p.tool).toBe(tool);
    expect(p.args()).toEqual(args);
    expect(p.ttlMs).toBe(ttl);
    expect(ALLOWED_TOOLS).toContain(p.tool);
  });
  it('get_wanted always sends its required scope', () => {
    for (const id of ['missing', 'upgradable'] as const) expect(PANELS[id].args()).toHaveProperty('scope');
  });
});

describe('visibility from configured services', () => {
  it('always shows health, queue and history', () => {
    expect(visiblePanels([])).toEqual(['health', 'queue', 'history']);
  });
  it('shows panels whose service type is configured, including instance ids', () => {
    const v = visiblePanels(['radarr/hd', 'plex', 'seerr', 'prowlarr', 'bazarr']);
    expect(v).toEqual(expect.arrayContaining(['playing', 'next-up', 'requests', 'indexers', 'subtitles', 'missing', 'upgradable', 'calendar']));
  });
  it('hides panels no configured service can feed', () => {
    const v = visiblePanels(['radarr']);
    for (const hidden of ['playing', 'next-up', 'requests', 'indexers', 'subtitles']) expect(v).not.toContain(hidden);
    expect(v).toContain('calendar');
  });
});

describe('list rows', () => {
  it('strips nulls so absent fields stay absent, never "null" or a made-up zero', () => {
    const { data } = map('queue', env([{ service: 'radarr', id: 7, title: 'Alien', status: 'downloading', sizeBytes: null, etaSeconds: null }]));
    expect(data.items[0]).toEqual({ service: 'radarr', id: 7, title: 'Alien', status: 'downloading' });
    expect(data.items[0]).not.toHaveProperty('etaSeconds');
  });
  it('drops a bad row, keeps the others, and never reports row contents', () => {
    const onDrop = vi.fn();
    const { data } = map('history', env([{ service: 'radarr', id: 1, at: 'x', event: 'grabbed', title: 'A' }, { service: 5, secret: 'hide-me' }]), onDrop);
    expect(data.items).toHaveLength(1);
    expect(onDrop).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(onDrop.mock.calls)).not.toContain('hide-me');
  });
  it('hasMore uses offset + returned < total, not truncated', () => {
    const raw = { items: [], total: 120, returned: 0, offset: 0, truncated: false, degraded: [] };
    expect(map('history', env([], { total: 120, truncated: false })).data.hasMore).toBe(true);
    expect(map('history', raw).data.hasMore).toBe(true);
    expect(map('history', env([])).data.hasMore).toBe(false);
  });
  it('an empty list with a non-empty degraded is an outage, and says which instance', () => {
    const r = map('missing', env([], { degraded: ['sonarr/4k'] }));
    expect(r.data.items).toEqual([]);
    expect(r.degraded).toEqual(['sonarr/4k']);
  });
  it('a malformed envelope throws so the panel becomes bad_response', () => {
    expect(() => map('queue', { nope: 1 })).toThrow();
  });
  it('carries indexer and subtitle envelope extras when well formed', () => {
    expect(map('indexers', env([], { disabledCount: 3, rejectionsUnavailable: ['x'] })).data).toMatchObject({ disabledCount: 3, rejectionsUnavailable: ['x'] });
    expect(map('subtitles', env([], { providersUnavailable: ['p'] })).data.providersUnavailable).toEqual(['p']);
    expect(map('indexers', env([], { disabledCount: 'many' })).data).not.toHaveProperty('disabledCount');
  });
  it('subtitles rows default missing to an empty list', () => {
    expect(map('subtitles', env([{ service: 'bazarr', kind: 'movie', id: 1, title: 'A' }])).data.items[0]).toMatchObject({ missing: [] });
  });

  it('keeps the per-service counts arr-mcp reports, numbers only', () => {
    const r = map('missing', env([], { counts: { lidarr: 3, 'radarr/Kids': 0, bad: 'x', neg: -1, frac: 1.5 } }));
    expect(r.data.counts).toEqual({ lidarr: 3, 'radarr/Kids': 0 });
    expect(map('missing', env([])).data).not.toHaveProperty('counts');
  });
});
