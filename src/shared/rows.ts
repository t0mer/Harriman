import { z } from 'zod';

// Row schemas from CLAUDE.md §5. arr-mcp leaves list rows untyped, so Harriman defines them.
// Fields marked `?` there are optional here; unknown fields are ignored. Services send `null` for
// absent values, so nulls are stripped before parsing.

const id = z.union([z.string(), z.number()]);

/** Services send `null` for absent values, at any depth. Drop them so optional fields stay absent. */
export const stripNulls = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(stripNulls);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null).map(([k, x]) => [k, stripNulls(x)]));
  }
  return v;
};
const row = <T extends z.ZodType>(s: T) => z.preprocess(stripNulls, s) as unknown as z.ZodType<z.infer<T>>;

export const queueRow = row(z.object({
  service: z.string(), id, title: z.string(), status: z.string(),
  protocol: z.string().optional(), sizeBytes: z.number().optional(), remainingBytes: z.number().optional(),
  etaSeconds: z.number().optional(), errorMessage: z.string().optional(), importState: z.string().optional(),
  client: z.string().optional(), statusMessages: z.array(z.unknown()).optional(), addedAt: z.string().optional(),
  category: z.string().optional(),
}));

export const playbackRow = row(z.object({
  service: z.string(), kind: z.string(), itemId: id, title: z.string(), seriesTitle: z.string().optional(),
  season: z.number().optional(), episode: z.number().optional(), user: z.string(),
  positionSeconds: z.number().optional(), runtimeSeconds: z.number().optional(), percentComplete: z.number().optional(),
  stream: z.object({ method: z.string().optional() }).optional(),
}));

export const calendarRow = row(z.object({
  service: z.string(), kind: z.string(), id, title: z.string(), seriesTitle: z.string().optional(),
  artist: z.string().optional(), season: z.number().optional(), episode: z.number().optional(),
  date: z.string(), hasFile: z.boolean(),
}));

export const requestRow = row(z.object({
  service: z.string(), id, status: z.string(), mediaType: z.string(), tmdbId: z.number().optional(),
  tvdbId: z.number().optional(), title: z.string().optional(), requestedBy: z.string(), requestedAt: z.string().optional(),
}));

export const historyRow = row(z.object({
  service: z.string(), id, at: z.string(), event: z.string(), title: z.string(),
  indexer: z.string().optional(), quality: z.string().optional(), reason: z.string().optional(),
}));

export const wantedRow = row(z.object({
  service: z.string(), kind: z.string(), id, title: z.string(), season: z.number().optional(),
  episode: z.number().optional(), episodeTitle: z.string().optional(), albumTitle: z.string().optional(),
  airDate: z.string().optional(), monitored: z.boolean(),
}));

export const indexerRow = row(z.object({
  service: z.string(), id, name: z.string(), enabled: z.boolean(), protocol: z.string(), priority: z.number(),
  disabledUntil: z.string().optional(), lastFailure: z.string().optional(),
}));

export const subtitleRow = row(z.object({
  service: z.string(), kind: z.string(), id, title: z.string(), episodeTitle: z.string().optional(),
  season: z.number().optional(), episode: z.number().optional(),
  missing: z.array(z.object({ name: z.string(), code2: z.string().optional(), forced: z.boolean().optional(), hearingImpaired: z.boolean().optional() })).default([]),
}));

export type QueueRow = z.infer<typeof queueRow>;
export type PlaybackRow = z.infer<typeof playbackRow>;
export type CalendarRow = z.infer<typeof calendarRow>;
export type RequestRow = z.infer<typeof requestRow>;
export type HistoryRow = z.infer<typeof historyRow>;
export type WantedRow = z.infer<typeof wantedRow>;
export type IndexerRow = z.infer<typeof indexerRow>;
export type SubtitleRow = z.infer<typeof subtitleRow>;

export type ListData<T> = {
  items: T[];
  total: number;
  /** Another page exists (offset + returned < total). */
  hasMore: boolean;
  note?: string;
  /** How many there are per service, for tools that report it (the whole list, not this page). */
  counts?: Record<string, number>;
  /** Extra envelope fields some tools add. */
  disabledCount?: number;
  rejectionsUnavailable?: string[];
  providersUnavailable?: string[];
};
