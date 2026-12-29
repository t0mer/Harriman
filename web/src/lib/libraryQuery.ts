// The library page keeps all its state in the URL, so any view (filters, page, open title) is a
// link that can be shared. The server validates everything again; this only shapes the URL.

export const FILTERS = ['kind', 'monitored', 'has_file', 'watched', 'genre', 'year', 'min_rating', 'sort'] as const;
export type Filters = Partial<Record<(typeof FILTERS)[number], string>>;

export function filtersFrom(p: URLSearchParams): Filters {
  const out: Filters = {};
  for (const k of FILTERS) {
    const v = p.get(k);
    if (v) out[k] = v;
  }
  return out;
}

/** What is sent to /api/library: the filters and the offset. Not kiosk, not the open title. */
export function apiQuery(p: URLSearchParams): URLSearchParams {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(filtersFrom(p))) q.set(k, v);
  const offset = p.get('offset');
  if (offset && offset !== '0') q.set('offset', offset);
  return q;
}

const LOOKUP_KEYS = ['o_kind', 'o_title', 'o_year', 'o_tmdb', 'o_tvdb'] as const;

function clearOpen(q: URLSearchParams): void {
  q.delete('open');
  for (const k of LOOKUP_KEYS) q.delete(k);
}

export function withOffset(p: URLSearchParams, offset: number): URLSearchParams {
  const q = new URLSearchParams(p);
  clearOpen(q);
  if (offset > 0) q.set('offset', String(offset));
  else q.delete('offset');
  return q;
}

/** A title an *arr manages, by service (an instance id such as `radarr/hd`) and id... */
export type ServiceTarget = { service: string; id: string };
/** ...or a title found by name and ids, which is how one only the media server holds is opened. */
export type LookupTarget = { lookup: { kind: 'movie' | 'series'; title: string; year?: number; tmdb?: string; tvdb?: string } };
export type OpenTarget = ServiceTarget | LookupTarget;

export const isLookup = (t: OpenTarget): t is LookupTarget => 'lookup' in t;

export function withOpen(p: URLSearchParams, t: OpenTarget | undefined): URLSearchParams {
  const q = new URLSearchParams(p);
  clearOpen(q);
  if (!t) return q;
  if (isLookup(t)) {
    q.set('open', 'lookup');
    q.set('o_kind', t.lookup.kind);
    q.set('o_title', t.lookup.title);
    if (t.lookup.year !== undefined) q.set('o_year', String(t.lookup.year));
    if (t.lookup.tmdb) q.set('o_tmdb', t.lookup.tmdb);
    if (t.lookup.tvdb) q.set('o_tvdb', t.lookup.tvdb);
  } else {
    q.set('open', `${t.service}:${t.id}`);
  }
  return q;
}

const ID = /^[1-9][0-9]{0,9}$/;

function lookupTarget(p: URLSearchParams): LookupTarget | undefined {
  const kind = p.get('o_kind');
  const title = p.get('o_title');
  const year = p.get('o_year');
  const tmdb = p.get('o_tmdb') ?? undefined;
  const tvdb = p.get('o_tvdb') ?? undefined;
  if (kind !== 'movie' && kind !== 'series') return undefined;
  if (!title || title.length > 200) return undefined;
  if (year !== null && !/^[0-9]{4}$/.test(year)) return undefined;
  if ((tmdb !== undefined && !ID.test(tmdb)) || (tvdb !== undefined && !ID.test(tvdb))) return undefined;
  if (tmdb === undefined && tvdb === undefined) return undefined;
  return { lookup: { kind, title, ...(year ? { year: Number(year) } : {}), ...(tmdb ? { tmdb } : {}), ...(tvdb ? { tvdb } : {}) } };
}

/** `service:id`, or `lookup` with its `o_*` parameters. Anything else is ignored. */
export function openTarget(p: URLSearchParams): OpenTarget | undefined {
  const v = p.get('open');
  if (!v) return undefined;
  if (v === 'lookup') return lookupTarget(p);
  const i = v.indexOf(':');
  if (i < 1) return undefined;
  const service = v.slice(0, i);
  const id = v.slice(i + 1);
  if (!/^[a-z][a-z0-9]{0,31}(\/[A-Za-z0-9_-]{1,32})?$/.test(service)) return undefined;
  if (!/^[A-Za-z0-9_.:-]{1,64}$/.test(id) || /^\.+$/.test(id)) return undefined;
  return { service, id };
}

// The last applied filters are remembered in the browser, so coming back to the Library puts you
// where you were. Storage can throw (private mode, blocked cookies), so every access is guarded.
const SAVED_KEY = 'harriman-library-filters';
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const browserStore = (): Store | undefined => {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
};

export function loadFilters(store: Store | undefined = browserStore()): Filters {
  try {
    const raw = store?.getItem(SAVED_KEY);
    const v: unknown = raw ? JSON.parse(raw) : undefined;
    const out: Filters = {};
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const k of FILTERS) {
        const x = (v as Record<string, unknown>)[k];
        if (typeof x === 'string' && x.length > 0 && x.length <= 100) out[k] = x;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveFilters(f: Filters, store: Store | undefined = browserStore()): void {
  try {
    if (Object.keys(f).length === 0) store?.removeItem(SAVED_KEY);
    else store?.setItem(SAVED_KEY, JSON.stringify(f));
  } catch { /* the filters just last until the page is left */ }
}

export const clearSavedFilters = (store: Store | undefined = browserStore()): void => saveFilters({}, store);

export function withFilters(p: URLSearchParams, f: Filters): URLSearchParams {
  const q = new URLSearchParams(p);
  for (const [k, v] of Object.entries(f)) q.set(k, v);
  return q;
}

/** A text search replaces the filtered list: `?q=` and, optionally, only films or only series. */
export function searchFrom(p: URLSearchParams): { q: string; kind?: string } | undefined {
  const q = (p.get('q') ?? '').trim();
  if (!q) return undefined;
  const kind = p.get('kind');
  return { q, ...(kind === 'movie' || kind === 'series' ? { kind } : {}) };
}

/** What is sent to /api/search. */
export function searchApiQuery(s: { q: string; kind?: string }): URLSearchParams {
  const out = new URLSearchParams({ q: s.q });
  if (s.kind) out.set('kind', s.kind);
  return out;
}
