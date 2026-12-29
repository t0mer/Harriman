import type { z } from 'zod';
import { parseEnvelope } from '../mcp/envelope.ts';
import type { AllowedTool } from '../mcp/tools.ts';
import type { ListData } from '../../shared/rows.ts';
import { calendarRow, historyRow, indexerRow, playbackRow, queueRow, requestRow, subtitleRow, wantedRow } from '../../shared/rows.ts';
import type { PanelId } from '../../shared/types.ts';
import type { PanelDef } from './types.ts';

const strings = (v: unknown): string[] | undefined => (Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as string[]) : undefined);

function listPanel<T>(o: {
  id: PanelId; tool: AllowedTool; args: Record<string, unknown>; ttlMs: number;
  needs: PanelDef<unknown>['needs']; row: z.ZodType<T>; extras?: readonly ('disabledCount' | 'rejectionsUnavailable' | 'providersUnavailable')[];
}): PanelDef<ListData<T>> {
  return {
    id: o.id, tool: o.tool, ttlMs: o.ttlMs, needs: o.needs, args: () => o.args,
    map(raw, onDrop) {
      const env = parseEnvelope(raw, o.row, onDrop);
      const top = (raw ?? {}) as Record<string, unknown>;
      const data: ListData<T> = { items: env.items, total: env.total, hasMore: env.hasMore, ...(env.note ? { note: env.note } : {}) };
      for (const k of o.extras ?? []) {
        const v = top[k];
        if (k === 'disabledCount' && typeof v === 'number') data.disabledCount = v;
        else if (k !== 'disabledCount' && strings(v)) data[k] = strings(v) as string[];
      }
      return { data, degraded: env.degraded };
    },
  };
}

const MIN = 60_000;
const ARR = ['radarr', 'sonarr', 'lidarr'];
const MEDIA_SERVERS = ['jellyfin', 'emby', 'plex'];

export const queuePanel = listPanel({ id: 'queue', tool: 'get_queue', args: { limit: 100 }, ttlMs: 10_000, needs: 'always', row: queueRow });
export const playingPanel = listPanel({ id: 'playing', tool: 'get_playback', args: { scope: 'active' }, ttlMs: 15_000, needs: MEDIA_SERVERS, row: playbackRow });
export const nextUpPanel = listPanel({ id: 'next-up', tool: 'get_playback', args: { scope: 'next_up' }, ttlMs: 5 * MIN, needs: MEDIA_SERVERS, row: playbackRow });
export const calendarPanel = listPanel({ id: 'calendar', tool: 'get_calendar', args: { days_back: 2, days_ahead: 14, limit: 200 }, ttlMs: 15 * MIN, needs: ['radarr', 'sonarr', 'whisparr', 'lidarr'], row: calendarRow });
export const requestsPanel = listPanel({ id: 'requests', tool: 'get_requests', args: { limit: 50 }, ttlMs: 2 * MIN, needs: ['seerr'], row: requestRow });
export const historyPanel = listPanel({ id: 'history', tool: 'get_history', args: { limit: 50 }, ttlMs: 2 * MIN, needs: 'always', row: historyRow });
export const missingPanel = listPanel({ id: 'missing', tool: 'get_wanted', args: { scope: 'missing' }, ttlMs: 30 * MIN, needs: ARR, row: wantedRow });
export const upgradablePanel = listPanel({ id: 'upgradable', tool: 'get_wanted', args: { scope: 'upgradable' }, ttlMs: 30 * MIN, needs: ARR, row: wantedRow });
export const indexersPanel = listPanel({ id: 'indexers', tool: 'get_indexers', args: {}, ttlMs: 5 * MIN, needs: ['prowlarr'], row: indexerRow, extras: ['disabledCount', 'rejectionsUnavailable'] });
export const subtitlesPanel = listPanel({ id: 'subtitles', tool: 'get_subtitles', args: {}, ttlMs: 30 * MIN, needs: ['bazarr'], row: subtitleRow, extras: ['providersUnavailable'] });
