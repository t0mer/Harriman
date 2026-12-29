// API types shared by the server and the UI. Platform-neutral: no node:* or cloudflare:* imports.

export type ErrorKind =
  | 'arr_mcp_unreachable'
  | 'arr_mcp_auth'
  | 'arr_mcp_forbidden'
  | 'timeout'
  | 'tool_error'
  | 'bad_response';

export type PanelResponse<T> = {
  data: T | null;
  /** ISO 8601, or null when nothing has ever been fetched. */
  fetchedAt: string | null;
  stale: boolean;
  /** Instance ids that did not answer. A short or empty list with a non-empty `degraded` is an outage. */
  degraded: string[];
  error?: { kind: ErrorKind; message: string };
};

export type ServiceHealth = {
  service: string;
  ok: boolean;
  latencyMs?: number;
  version?: string;
  error?: { kind: string; detail?: string; remedy?: string };
};

export type HealthData = {
  services: ServiceHealth[];
  failures: { service: string; source: string; type: string; message: string }[];
  /** Sizes in bytes; formatted only in the UI. */
  disks: { freeBytes: number; totalBytes?: number; services: string[]; mounts: string[] }[];
  scans: { service: string; lastCompleted?: string; running?: boolean }[];
};

export type PanelId =
  | 'health' | 'queue' | 'playing' | 'next-up' | 'calendar' | 'requests'
  | 'history' | 'missing' | 'upgradable' | 'indexers' | 'subtitles';

export type Meta = {
  version: string;
  theme: 'light' | 'dark' | 'system';
  /** Panels that can be shown for the configured services. */
  panels: PanelId[];
  /** Configured service ids (an instance id may be `radarr/hd`). */
  services: string[];
};
