import { MESSAGES, McpCallError } from '../mcp/errors.ts';
import type { Gateway } from '../mcp/gateway.ts';
import type { HealthData, PanelId, PanelResponse } from '../../shared/types.ts';
import { healthPanel } from './health.ts';
import { serviceType, type PanelDef } from './types.ts';

// Library and details are served by their own routes, not this registry.
export const PANELS: Readonly<Record<PanelId, PanelDef<never>>> = { health: healthPanel } as never;

export const isPanelId = (id: string): id is PanelId => Object.hasOwn(PANELS, id);

export type PanelLog = (event: Record<string, unknown>) => void;

/** Calls arr-mcp and maps the result. Throws McpCallError; messages are safe to show. */
export async function loadPanel<T>(def: PanelDef<T>, gateway: Gateway, log: PanelLog, now: () => number): Promise<PanelResponse<T>> {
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
  return { data: mapped.data, fetchedAt: new Date(now()).toISOString(), stale: false, degraded: mapped.degraded };
}

/** Panels that can be shown, given the configured service ids. */
export function visiblePanels(services: readonly string[]): PanelId[] {
  const types = new Set(services.map(serviceType));
  return (Object.values(PANELS) as PanelDef<unknown>[])
    .filter((p) => p.needs === 'always' || p.needs.some((n) => types.has(n)))
    .map((p) => p.id);
}

export const configuredServices = (health: HealthData): string[] => health.services.map((s) => s.service);
