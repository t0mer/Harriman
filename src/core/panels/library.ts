import { parseEnvelope } from '../mcp/envelope.ts';
import { LIBRARY_PAGE_SIZE, libraryItem, type LibraryArgs, type LibraryData, type LibraryItem } from '../../shared/library.ts';

import { LIBRARY_TTL_MS } from '../../shared/ttl.ts';
export { LIBRARY_TTL_MS };

const KINDS = ['movie', 'series', 'artist', 'book'];
const SORTS = ['rating', 'year', 'title', 'added'];
const ALLOWED = new Set(['kind', 'monitored', 'has_file', 'watched', 'genre', 'year', 'min_rating', 'sort', 'offset']);

export type QueryResult = { ok: true; args: LibraryArgs } | { ok: false; error: string };

/** Validates the library filters. Anything unknown or out of range is refused (a 400). */
export function parseLibraryQuery(params: URLSearchParams): QueryResult {
  const bad = (error: string): QueryResult => ({ ok: false, error });
  const seen = new Set<string>();
  for (const k of params.keys()) {
    if (!ALLOWED.has(k)) return bad(`unknown parameter: ${k.slice(0, 32)}`);
    if (seen.has(k)) return bad(`repeated parameter: ${k}`);
    seen.add(k);
  }
  const args: LibraryArgs = { limit: LIBRARY_PAGE_SIZE, offset: 0 };
  const bool = (k: 'monitored' | 'has_file' | 'watched'): string | undefined => {
    const v = params.get(k);
    if (v === null) return undefined;
    if (v !== 'true' && v !== 'false') return k;
    args[k] = v === 'true';
    return undefined;
  };
  for (const k of ['monitored', 'has_file', 'watched'] as const) {
    const e = bool(k);
    if (e) return bad(`${e} must be true or false`);
  }
  const kind = params.get('kind');
  if (kind !== null) {
    if (!KINDS.includes(kind)) return bad('kind is not one of movie, series, artist, book');
    args.kind = kind;
  }
  const sort = params.get('sort');
  if (sort !== null) {
    if (!SORTS.includes(sort)) return bad('sort is not one of rating, year, title, added');
    args.sort = sort;
  }
  const genre = params.get('genre');
  if (genre !== null) {
    if (genre.length < 1 || genre.length > 64) return bad('genre must be 1 to 64 characters');
    args.genre = genre;
  }
  const year = params.get('year');
  if (year !== null) {
    if (!/^\d{4}$/.test(year) || +year < 1850 || +year > 2100) return bad('year must be 1850 to 2100');
    args.year = +year;
  }
  const rating = params.get('min_rating');
  if (rating !== null) {
    if (!/^\d{1,2}(\.\d{1,2})?$/.test(rating) || +rating > 10) return bad('min_rating must be 0 to 10');
    args.min_rating = +rating;
  }
  const offset = params.get('offset');
  if (offset !== null) {
    if (!/^\d{1,6}$/.test(offset) || +offset > 100_000) return bad('offset must be a whole number up to 100000');
    args.offset = +offset;
  }
  return { ok: true, args };
}

/** Equivalent queries share one cache entry: sorted keys, defaults removed. */
export function libraryKey(args: LibraryArgs): string {
  const entries = Object.entries(args).filter(([k, v]) => v !== undefined && k !== 'limit' && !(k === 'offset' && v === 0));
  return `library:${JSON.stringify(entries.sort(([a], [b]) => (a < b ? -1 : 1)))}`;
}

const POSTER_HOSTS = new Set(['image.tmdb.org', 'artworks.thetvdb.com']);

/** Poster URLs come only from TMDB and TheTVDB over https; the browser loads them directly. */
export function posterUrl(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  try {
    const u = new URL(v);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || !POSTER_HOSTS.has(u.hostname)) return undefined;
    return u.href; // what was checked is what is returned
  } catch {
    return undefined;
  }
}

export type Card = { overview?: string; poster?: string; type?: string; service?: string; id?: string; tmdb?: string; tvdb?: string };
const text = (v: unknown): string | undefined => (typeof v === 'string' || typeof v === 'number' ? String(v) : undefined);
const rec = (v: unknown): Record<string, unknown> | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);

export function readCards(cards: unknown): Card[] {
  const items = rec(cards)?.['items'];
  if (!Array.isArray(items)) return [];
  const out: Card[] = [];
  for (const raw of items) {
    const c = rec(raw);
    if (!c) continue;
    const ref = rec(c['ref']);
    const ids = rec(c['ids']);
    const poster = posterUrl(c['poster']);
    const card: Card = {};
    if (typeof c['overview'] === 'string' && c['overview'].length <= 4000) card.overview = c['overview'];
    if (poster) card.poster = poster;
    if (typeof c['type'] === 'string') card.type = c['type'];
    const s = text(ref?.['service']);
    const i = text(ref?.['id']);
    if (s) card.service = s;
    if (i) card.id = i;
    const tmdb = text(ids?.['tmdb']);
    const tvdb = text(ids?.['tvdb']);
    if (tmdb) card.tmdb = tmdb;
    if (tvdb) card.tvdb = tvdb;
    out.push(card);
  }
  return out;
}

/** Match by ref.service + ref.id first, then by tmdb (film) or tvdb (series) id. Never by position. */
export function matchPoster(item: Omit<LibraryItem, 'poster'>, cards: Card[]): string | undefined {
  const a = item.acquisition;
  if (a?.service && a.id !== undefined) {
    const hit = cards.find((c) => c.service === a.service && c.id === String(a.id));
    if (hit) return hit.poster;
  }
  const key = item.kind === 'movie' ? 'tmdb' : item.kind === 'series' ? 'tvdb' : undefined;
  const id = key ? item.ids[key] : undefined;
  if (key && id !== undefined) {
    const type = item.kind;
    return cards.find((c) => c.type === type && c[key] === String(id))?.poster;
  }
  return undefined;
}

export function mapLibrary(raw: unknown, cards: unknown, onDrop: (reason: string) => void): { data: LibraryData; degraded: string[] } {
  const env = parseEnvelope(raw, libraryItem, onDrop);
  const list = readCards(cards);
  const items = env.items.map((it): LibraryItem => {
    const poster = matchPoster(it, list);
    return poster ? { ...it, poster } : it;
  });
  return { data: { items, total: env.total, offset: env.offset, hasMore: env.hasMore }, degraded: env.degraded };
}
