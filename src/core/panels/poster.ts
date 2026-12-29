import { readCards } from './library.ts';

/** A poster for a title no *arr manages. Posters almost never change, so a day is plenty. */
export const POSTER_TTL_MS = 24 * 60 * 60_000;

export type PosterWant = { kind: 'movie' | 'series'; tmdb?: string; tvdb?: string };
export type PosterData = { poster?: string };

export type PosterQuery =
  | { ok: true; args: { query: string; source: 'discover'; kind: 'movie' | 'series' }; key: string; want: PosterWant }
  | { ok: false; error: string };

const KNOWN = new Set(['kind', 'title', 'year', 'tmdb', 'tvdb']);
const ID = /^[1-9][0-9]{0,9}$/;
const CONTROL = /[\u0000-\u001f\u007f]/;

/**
 * `?kind=&title=&year=&tmdb=&tvdb=`. At least one id is required: a poster is only ever taken
 * from a card whose id matches, so a title alone could never be trusted to pick the right one.
 */
export function parsePosterQuery(params: URLSearchParams): PosterQuery {
  const seen = new Set<string>();
  for (const k of params.keys()) {
    if (!KNOWN.has(k) || seen.has(k)) return { ok: false, error: `unknown or repeated parameter: ${k}` };
    seen.add(k);
  }
  const kind = params.get('kind');
  if (kind !== 'movie' && kind !== 'series') return { ok: false, error: 'kind must be movie or series' };
  const title = params.get('title');
  if (!title || title.length > 200 || CONTROL.test(title)) return { ok: false, error: 'title must be 1 to 200 characters' };
  const yearRaw = params.get('year');
  if (yearRaw !== null && !(/^[0-9]{4}$/.test(yearRaw) && +yearRaw >= 1850 && +yearRaw <= 2100)) return { ok: false, error: 'year must be 1850 to 2100' };
  const tmdb = params.get('tmdb') ?? undefined;
  const tvdb = params.get('tvdb') ?? undefined;
  if ((tmdb !== undefined && !ID.test(tmdb)) || (tvdb !== undefined && !ID.test(tvdb))) return { ok: false, error: 'ids must be positive integers' };
  if (tmdb === undefined && tvdb === undefined) return { ok: false, error: 'tmdb or tvdb is required' };
  return {
    ok: true,
    // A trailing year in the query is read by arr-mcp as the year.
    args: { query: yearRaw ? `${title} ${yearRaw}` : title, source: 'discover', kind },
    key: `poster:${kind}:tmdb=${tmdb ?? ''}:tvdb=${tvdb ?? ''}`,
    want: { kind, ...(tmdb ? { tmdb } : {}), ...(tvdb ? { tvdb } : {}) },
  };
}

/** The poster of the card whose id matches: tvdb first for a series, tmdb for a film. Never by position. */
export function mapPoster(cards: unknown, want: PosterWant): { data: PosterData; degraded: string[] } {
  const list = readCards(cards).filter((c) => c.type === want.kind);
  const hit =
    want.kind === 'series'
      ? list.find((c) => want.tvdb !== undefined && c.tvdb === want.tvdb) ?? list.find((c) => want.tmdb !== undefined && c.tmdb === want.tmdb)
      : list.find((c) => want.tmdb !== undefined && c.tmdb === want.tmdb);
  return { data: hit?.poster ? { poster: hit.poster } : {}, degraded: [] };
}
