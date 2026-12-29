import { MESSAGES, McpCallError } from '../mcp/errors.ts';
import type { Gateway } from '../mcp/gateway.ts';
import type { AllowedTool } from '../mcp/tools.ts';
import type { HealthData, PanelId, PanelResponse } from '../../shared/types.ts';
import { healthPanel } from './health.ts';
import { calendarPanel, historyPanel, indexersPanel, missingPanel, nextUpPanel, playingPanel, queuePanel, requestsPanel, subtitlesPanel, upgradablePanel } from './lists.ts';
import { createRefresher, type Fetcher } from '../store/refresh.ts';
import { serviceType, type PanelDef } from './types.ts';

// Library and details are served by their own routes, not this registry.
export const PANELS = {
  health: healthPanel, queue: queuePanel, playing: playingPanel, 'next-up': nextUpPanel, calendar: calendarPanel,
  requests: requestsPanel, history: historyPanel, missing: missingPanel, upgradable: upgradablePanel,
  indexers: indexersPanel, subtitles: subtitlesPanel,
} as unknown as Readonly<Record<PanelId, PanelDef<never>>>;

export const isPanelId = (id: string): id is PanelId => Object.hasOwn(PANELS, id);

export type PanelLog = (event: Record<string, unknown>) => void;

export type Refresher = ReturnType<typeof createRefresher>;

/** The fetcher for one panel: call arr-mcp, validate and map. Throws McpCallError (safe messages). */
export function panelFetcher<T>(def: PanelDef<T>, gateway: Gateway, log: PanelLog, now: () => number): Fetcher {
  return async () => {
    const started = now();
    const result = await gateway.call(def.tool, def.args());
    let dropped = 0;
    let mapped: { data: T; degraded: string[] };
    try {
      mapped = def.map(result.data, () => void dropped++);
    } catch {
      throw new McpCallError('bad_response', MESSAGES.bad);
    }
    // Never log arguments, results or row contents.
    log({ level: dropped ? 'warn' : 'info', event: 'panel_loaded', panel: def.id, tool: def.tool, ms: now() - started, degraded: mapped.degraded.length, droppedRows: dropped });
    return mapped;
  };
}

/** Any keyed fetch through the cache. 502 only when there is no snapshot and an error. */
export async function serveKeyed<T>(refresher: Refresher, key: string, ttlMs: number, fetcher: Fetcher): Promise<{ status: 200 | 502; body: PanelResponse<T> }> {
  const e = await refresher.get(key, ttlMs, fetcher);
  const body: PanelResponse<T> = {
    data: e.data as T | null,
    fetchedAt: e.fetchedAt === null ? null : new Date(e.fetchedAt).toISOString(),
    stale: e.stale,
    degraded: e.degraded,
    ...(e.error ? { error: e.error } : {}),
  };
  return { status: e.data === null ? 502 : 200, body };
}

export const servePanel = <T>(def: PanelDef<T>, refresher: Refresher, gateway: Gateway, log: PanelLog, now: () => number) =>
  serveKeyed<T>(refresher, def.id, def.ttlMs, panelFetcher(def, gateway, log, now));

/** A fetcher that calls one tool and maps its result (and poster cards) with `map`. */
export function toolFetcher<T>(gateway: Gateway, tool: AllowedTool, args: Record<string, unknown>, map: (data: unknown, cards: unknown, onDrop: (r: string) => void) => { data: T; degraded: string[] }, log: PanelLog, name: string): Fetcher {
  return async () => {
    const res = await gateway.call(tool, args);
    let dropped = 0;
    try {
      const mapped = map(res.data, res.cards, () => void dropped++);
      log({ level: dropped ? 'warn' : 'info', event: 'panel_loaded', panel: name, tool, degraded: mapped.degraded.length, droppedRows: dropped });
      return mapped;
    } catch {
      throw new McpCallError('bad_response', MESSAGES.bad);
    }
  };
}

/** Panels that can be shown, given the configured service ids. */
export function visiblePanels(services: readonly string[]): PanelId[] {
  const types = new Set(services.map(serviceType));
  return (Object.values(PANELS) as PanelDef<unknown>[])
    .filter((p) => p.needs === 'always' || p.needs.some((n) => types.has(n)))
    .map((p) => p.id);
}

export const configuredServices = (health: HealthData): string[] => health.services.map((s) => s.service);
