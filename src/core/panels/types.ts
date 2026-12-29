import type { AllowedTool } from '../mcp/tools.ts';
import type { PanelId } from '../../shared/types.ts';

export type PanelDef<T> = {
  id: PanelId;
  tool: AllowedTool;
  ttlMs: number;
  /** Service types (radarr, plex, ...) of which at least one must be configured, or 'always'. */
  needs: readonly string[] | 'always';
  args(): Record<string, unknown>;
  /**
   * Validate and map the tool's `structuredContent` (already unfenced). Bad rows are dropped via
   * `onDrop` (reason only, never row contents); a malformed whole response throws.
   */
  map(raw: unknown, onDrop: (reason: string) => void): { data: T; degraded: string[] };
};

/** `radarr/hd` is an instance id of service type `radarr`. */
export const serviceType = (id: string): string => id.split('/')[0] ?? id;
