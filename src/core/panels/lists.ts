import type { z } from 'zod';
import { parseEnvelope } from '../mcp/envelope.ts';
import type { AllowedTool } from '../mcp/tools.ts';
import type { ListData } from '../../shared/rows.ts';
import { calendarRow, historyRow, indexerRow, playbackRow, queueRow, requestRow, subtitleRow, wantedRow } from '../../shared/rows.ts';
import type { PanelId } from '../../shared/types.ts';
import { PANEL_TTL_MS } from '../../shared/ttl.ts';
import type { PanelDef } from './types.ts';

const strings = (v: unknown): string[] | undefined => (Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as string[]) : undefined);

function listPanel<T>(o: {
  id: PanelId; tool: AllowedTool; args: Record<string, unknown>;
  needs: PanelDef<unknown>['needs']; row: z.ZodType<T>; extras?: readonly ('disabledCount' | 'rejectionsUnavailable' | 'providersUnavailable')[];
}): PanelDef<ListData<T>> {
  return {
    id: o.id, tool: o.tool, ttlMs: PANEL_TTL_MS[o.id], needs: o.needs, args: () => o.args,
    map(raw, onDrop) {
      const env = parseEnvelope(raw, o.row, onDrop);
      const top = (raw ?? {}) as Record<string, unknown>;
      const data: ListData<T> = { items: env.items, total: env.total, hasMore: env.hasMore, ...(env.note ? { note: env.note } : {}) };
      const counts = Object.entries(env.counts ?? {}).filter((e): e is [string, number] => typeof e[1] === 'number' && Number.isInteger(e[1]) && e[1] >= 0);
      if (counts.length > 0) data.counts = Object.fromEntries(counts);
      for (const k of o.extras ?? []) {
        const v = top[k];
        if (k === 'disabledCount' && typeof v === 'number') data.disabledCount = v;
        else if (k !== 'disabledCount' && strings(v)) data[k] = strings(v) as string[];
      }
      return { data, degraded: env.degraded };
    },
  };
}

const ARR = ['radarr', 'sonarr', 'lidarr'];
const MEDIA_SERVERS = ['jellyfin', 'emby', 'plex'];

export const queuePanel = listPanel({ id: 'queue', tool: 'get_queue', args: { limit: 100 }, needs: 'always', row: queueRow });
export const playingPanel = listPanel({ id: 'playing', tool: 'get_playback', args: { scope: 'active' }, needs: MEDIA_SERVERS, row: playbackRow });
export const nextUpPanel = listPanel({ id: 'next-up', tool: 'get_playback', args: { scope: 'next_up' }, needs: MEDIA_SERVERS, row: playbackRow });
export const calendarPanel = listPanel({ id: 'calendar', tool: 'get_calendar', args: { days_back: 2, days_ahead: 14, limit: 200 }, needs: ['radarr', 'sonarr', 'whisparr', 'lidarr'], row: calendarRow });
export const requestsPanel = listPanel({ id: 'requests', tool: 'get_requests', args: { limit: 50 }, needs: ['seerr'], row: requestRow });
export const historyPanel = listPanel({ id: 'history', tool: 'get_history', args: { limit: 50 }, needs: 'always', row: historyRow });
export const missingPanel = listPanel({ id: 'missing', tool: 'get_wanted', args: { scope: 'missing' }, needs: ARR, row: wantedRow });
export const upgradablePanel = listPanel({ id: 'upgradable', tool: 'get_wanted', args: { scope: 'upgradable' }, needs: ARR, row: wantedRow });
export const indexersPanel = listPanel({ id: 'indexers', tool: 'get_indexers', args: {}, needs: ['prowlarr'], row: indexerRow, extras: ['disabledCount', 'rejectionsUnavailable'] });
export const subtitlesPanel = listPanel({ id: 'subtitles', tool: 'get_subtitles', args: {}, needs: ['bazarr'], row: subtitleRow, extras: ['providersUnavailable'] });
