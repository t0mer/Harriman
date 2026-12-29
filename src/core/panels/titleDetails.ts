import { detailsItem, type DetailsData } from '../../shared/library.ts';
import { readCards } from './library.ts';
import { parsePosterQuery, type PosterWant } from './poster.ts';

export const TITLE_TTL_MS = 15 * 60_000;

export type TitleQuery =
  | { ok: true; args: { query: string }; key: string; want: PosterWant }
  | { ok: false; error: string };

/**
 * A title found by name rather than by an *arr id, which is how a title only the media server
 * holds is opened. The same validation as a poster lookup, and an id is required for the same
 * reason: the answer is only trusted when its ids match the ones asked for.
 */
export function parseTitleQuery(params: URLSearchParams): TitleQuery {
  const p = parsePosterQuery(params);
  if (!p.ok) return p;
  return { ok: true, args: { query: p.args.query }, key: `details:title:${p.want.kind}:tmdb=${p.want.tmdb ?? ''}:tvdb=${p.want.tvdb ?? ''}`, want: p.want };
}

/** The merged record, checked to be the title that was asked for, with the poster and overview of its own card. */
export function mapTitleDetails(raw: unknown, cards: unknown, want: PosterWant): { data: DetailsData; degraded: string[] } {
  const parsed = detailsItem.parse(raw);
  const same = (a: string | number | undefined, b: string | undefined) => a === undefined || b === undefined || String(a) === b;
  if (parsed.kind !== want.kind || !same(parsed.ids['tmdb'], want.tmdb) || !same(parsed.ids['tvdb'], want.tvdb)) {
    throw new Error('the answer is a different title');
  }
  const mine = readCards(cards).find((c) => c.type === want.kind && ((want.tmdb !== undefined && c.tmdb === want.tmdb) || (want.tvdb !== undefined && c.tvdb === want.tvdb)));
  const data: DetailsData = { ...parsed, ...(mine?.poster ? { poster: mine.poster } : {}), ...(parsed.overview === undefined && mine?.overview ? { overview: mine.overview } : {}) };
  return { data, degraded: [] };
}
