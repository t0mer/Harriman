import { z } from 'zod';
import { parseEnvelope } from '../mcp/envelope.ts';
import { stripNulls } from '../../shared/rows.ts';
import type { LibraryData, LibraryItem } from '../../shared/library.ts';
import { LIBRARY_TTL_MS } from '../../shared/ttl.ts';
import { matchPoster, readCards } from './library.ts';

export { LIBRARY_TTL_MS as SEARCH_TTL_MS };

const KINDS = ['movie', 'series'];
const CONTROL = /[\u0000-\u001f\u007f]/;
export const SEARCH_LIMIT = 40;

export type SearchQuery =
  | { ok: true; args: { query: string; limit: number; kind?: string }; key: string }
  | { ok: false; error: string };

/** `?q=&kind=`: the text to look for, and optionally only films or only series. */
export function parseSearchQuery(params: URLSearchParams): SearchQuery {
  const seen = new Set<string>();
  for (const k of params.keys()) {
    if ((k !== 'q' && k !== 'kind') || seen.has(k)) return { ok: false, error: `unknown or repeated parameter: ${k.slice(0, 32)}` };
    seen.add(k);
  }
  const q = (params.get('q') ?? '').trim();
  if (q.length < 1 || q.length > 100 || CONTROL.test(q)) return { ok: false, error: 'q must be 1 to 100 characters' };
  const kind = params.get('kind');
  if (kind !== null && !KINDS.includes(kind)) return { ok: false, error: 'kind must be movie or series' };
  return {
    ok: true,
    args: { query: q, limit: SEARCH_LIMIT, ...(kind ? { kind } : {}) },
    key: `library:search:${kind ?? ''}:${q.toLowerCase()}`,
  };
}

const scalar = z.union([z.string(), z.number()]);
const hit = z.preprocess(stripNulls, z.object({
  service: z.string(), kind: z.string(), id: scalar.optional(), title: z.string(),
  year: z.number().optional(), genres: z.array(z.string()).optional(),
  ids: z.record(z.string(), scalar).default({}),
  monitored: z.boolean().optional(), hasFile: z.boolean().optional(),
  ratings: z.record(z.string(), z.number()).optional(),
}));
type Hit = z.infer<typeof hit>;

const MEDIA_SERVERS = new Set(['plex', 'jellyfin', 'emby']);
const isMedia = (service: string): boolean => MEDIA_SERVERS.has(service.split('/')[0] ?? service);

/** The same title in an *arr and on the media server is one tile: matched by kind and TMDB or TVDB id. */
const identity = (h: Hit): string[] => [
  ...(h.ids['tmdb'] !== undefined ? [`${h.kind}:tmdb:${h.ids['tmdb']}`] : []),
  ...(h.ids['tvdb'] !== undefined ? [`${h.kind}:tvdb:${h.ids['tvdb']}`] : []),
  `${h.kind}:title:${h.title.trim().toLowerCase()}:${h.year ?? ''}`,
];

export function mapSearch(raw: unknown, cards: unknown, onDrop: (reason: string) => void): { data: LibraryData; degraded: string[] } {
  const env = parseEnvelope(raw, hit, onDrop);
  const groups: { arr?: Hit; media?: Hit; ids: Record<string, string | number> }[] = [];
  const at = new Map<string, number>();
  for (const h of env.items) {
    const keys = identity(h);
    let i = keys.map((k) => at.get(k)).find((x) => x !== undefined);
    if (i === undefined) {
      i = groups.length;
      groups.push({ ids: {} });
    }
    const g = groups[i] as (typeof groups)[number];
    if (isMedia(h.service)) g.media ??= h;
    else g.arr ??= h;
    g.ids = { ...g.ids, ...h.ids };
    for (const k of keys) at.set(k, i);
  }
  const list = readCards(cards);
  const items = groups.map((g): LibraryItem => {
    const base = (g.arr ?? g.media) as Hit;
    const item: Omit<LibraryItem, 'poster'> = {
      kind: base.kind, title: base.title, ids: g.ids,
      presence: g.arr && g.media ? 'both' : g.arr ? 'arr_only' : 'jellyfin_only',
      ...(base.year !== undefined ? { year: base.year } : {}),
      ...(base.genres ? { genres: base.genres } : {}),
      ...(base.ratings ? { ratings: base.ratings } : {}),
      ...(g.arr?.id !== undefined ? { acquisition: { service: g.arr.service, id: g.arr.id, ...(g.arr.monitored !== undefined ? { monitored: g.arr.monitored } : {}), ...(g.arr.hasFile !== undefined ? { hasFile: g.arr.hasFile } : {}) } } : {}),
    };
    const poster = matchPoster(item, list);
    return poster ? { ...item, poster } : item;
  });
  return { data: { items, total: items.length, offset: 0, hasMore: false }, degraded: env.degraded };
}
