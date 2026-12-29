import { ImageOff } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { DetailsData } from '../../../src/shared/library.ts';
import type { PanelResponse } from '../../../src/shared/types.ts';
import { LIBRARY_PAGE_SIZE, type LibraryItem } from '../../../src/shared/library.ts';
import { useDetails, useLibrary, usePoster, useSearch, useTitle } from '../data/hooks.ts';
import { cn } from '../lib/cn.ts';
import { imdbUrl } from '../lib/links.ts';
import { formatBytes, formatClock } from '../lib/format.ts';
import { apiQuery, clearSavedFilters, filtersFrom, isLookup, loadFilters, openTarget, saveFilters, withFilters, type Filters, searchApiQuery, searchFrom, withOffset, withOpen, type OpenTarget } from '../lib/libraryQuery.ts';
import { navigate } from '../router.ts';
import { T } from '../ui/Text.tsx';

const field = 'rounded border border-[var(--border)] bg-transparent px-2 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-[var(--accent)]';
const KINDS = ['movie', 'series', 'artist', 'book'];
const SORTS = ['title', 'year', 'rating', 'added'];
const here = (p: URLSearchParams) => `/library${p.size ? `?${p}` : ''}`;
const idOf = (v: string | number | undefined): string | undefined => (v !== undefined && /^[1-9][0-9]{0,9}$/.test(String(v)) ? String(v) : undefined);

/** Managed by an *arr: open it by service and id. Otherwise (a media-server-only title) by name and ids, when it has any. */
const itemTarget = (i: LibraryItem): OpenTarget | undefined => {
  if (i.acquisition?.id !== undefined) return { service: i.acquisition.service, id: String(i.acquisition.id) };
  const tmdb = idOf(i.ids['tmdb']);
  const tvdb = idOf(i.ids['tvdb']);
  if ((i.kind !== 'movie' && i.kind !== 'series') || (!tmdb && !tvdb)) return undefined;
  return { lookup: { kind: i.kind, title: i.title.slice(0, 200), ...(i.year !== undefined && i.year >= 1850 && i.year <= 2100 ? { year: i.year } : {}), ...(tmdb ? { tmdb } : {}), ...(tvdb ? { tvdb } : {}) } };
};

/** The poster arr-mcp's cards carried, or else one looked up by id; a plain tile when there is none. */
function PosterTile({ item }: { item: LibraryItem }) {
  const found = usePoster({ kind: item.kind, title: item.title, year: item.year, ids: item.ids }, item.poster === undefined);
  const src = item.poster ?? found.data?.data?.poster;
  return src
    ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-[2/3] w-full rounded object-cover" />
    : <span className={cn('flex aspect-[2/3] w-full items-center justify-center rounded border border-[var(--border)] bg-[var(--surface)] p-2 text-[var(--muted)]', found.isFetching && 'animate-pulse')}><ImageOff aria-hidden className="size-6" /></span>;
}

export function LibraryPage() {
  const params = new URLSearchParams(location.search);
  const query = apiQuery(params).toString();
  const filters = filtersFrom(params);
  const offset = Number(params.get('offset') ?? 0) || 0;
  const open = openTarget(params);
  // Arriving with no filters in the URL puts back the last ones applied; Clear forgets them.
  const search = searchFrom(params);
  const saved = Object.keys(filters).length === 0 && !open && offset === 0 && !search ? loadFilters() : {};
  const restoring = Object.keys(saved).length > 0;
  const savedKey = JSON.stringify(saved);
  useEffect(() => {
    if (restoring) navigate(here(withFilters(new URLSearchParams(location.search), JSON.parse(savedKey) as Filters)), true);
  }, [restoring, savedKey]);
  const library = useLibrary(query, !restoring && !search);
  const found = useSearch(search ? searchApiQuery(search).toString() : '', Boolean(search));
  const q = search ? found : library;
  const [local, setLocal] = useState<LibraryItem | undefined>();

  function onFilter(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const next = new URLSearchParams();
    for (const k of ['kind', 'monitored', 'has_file', 'watched', 'genre', 'year', 'min_rating', 'sort']) {
      const v = String(data.get(k) ?? '').trim();
      if (v) next.set(k, v);
    }
    saveFilters(filtersFrom(next));
    if (params.get('kiosk')) next.set('kiosk', params.get('kiosk') as string);
    navigate(here(next)); // a new filter starts again from the first page
  }

  function onSearch(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const next = new URLSearchParams();
    const text = String(data.get('q') ?? '').trim();
    if (text) next.set('q', text);
    const kind = String(data.get('kind') ?? '');
    if (text && kind) next.set('kind', kind);
    if (params.get('kiosk')) next.set('kiosk', params.get('kiosk') as string);
    navigate(here(next));
  }

  const resp = q.data;
  const data = resp?.data;
  const tri = (name: string, label: string) => (
    <label className="flex flex-col gap-1 text-xs">{label}
      <select name={name} defaultValue={filters[name as keyof typeof filters] ?? ''} className={field}>
        <option value="">Any</option><option value="true">Yes</option><option value="false">No</option>
      </select>
    </label>
  );

  return (
    <>
      <form onSubmit={onSearch} role="search" aria-label="Search the library" key={`s:${search?.q ?? ''}:${search?.kind ?? ''}`}
        className="flex flex-wrap items-end gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
        <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs">Search by title
          <input name="q" type="search" maxLength={100} dir="auto" defaultValue={search?.q ?? ''} className={`${field} w-full`} />
        </label>
        <label className="flex flex-col gap-1 text-xs">Kind
          <select name="kind" defaultValue={search?.kind ?? ''} className={field}><option value="">Any</option><option>movie</option><option>series</option></select>
        </label>
        <button type="submit" className="rounded bg-[var(--accent)] px-3 py-1.5 text-sm font-medium text-[var(--accent-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]">Search</button>
        {search && <a href="/library" onClick={(e) => { e.preventDefault(); navigate(here(new URLSearchParams(params.get('kiosk') ? { kiosk: params.get('kiosk') as string } : {}))); }} className="px-1 py-1.5 text-sm underline">Clear search</a>}
      </form>

      {!search && <form onSubmit={onFilter} aria-label="Library filters" key={params.toString().replace(/&?(offset|open)=[^&]*/g, '')}
        className="flex flex-wrap items-end gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
        <label className="flex flex-col gap-1 text-xs">Kind
          <select name="kind" defaultValue={filters.kind ?? ''} className={field}><option value="">Any</option>{KINDS.map((k) => <option key={k}>{k}</option>)}</select>
        </label>
        {tri('monitored', 'Monitored')}
        {tri('has_file', 'Has file')}
        {tri('watched', 'Watched')}
        <label className="flex flex-col gap-1 text-xs">Genre
          <input name="genre" type="text" maxLength={64} defaultValue={filters.genre ?? ''} className={`${field} w-32`} />
        </label>
        <label className="flex flex-col gap-1 text-xs">Year
          <input name="year" type="text" inputMode="numeric" pattern="\d{4}" defaultValue={filters.year ?? ''} className={`${field} w-20`} />
        </label>
        <label className="flex flex-col gap-1 text-xs">Min rating
          <input name="min_rating" type="text" inputMode="decimal" pattern="\d{1,2}(\.\d{1,2})?" defaultValue={filters.min_rating ?? ''} className={`${field} w-20`} />
        </label>
        <label className="flex flex-col gap-1 text-xs">Sort
          <select name="sort" defaultValue={filters.sort ?? ''} className={field}><option value="">Default</option>{SORTS.map((k) => <option key={k}>{k}</option>)}</select>
        </label>
        <button type="submit" className="rounded bg-[var(--accent)] px-3 py-1.5 text-sm font-medium text-[var(--accent-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]">Apply</button>
        {Object.keys(filters).length > 0 && (
          <a href="/library" onClick={(e) => { e.preventDefault(); clearSavedFilters(); navigate('/library'); }} className="px-1 py-1.5 text-sm underline">Clear</a>
        )}
      </form>}

      {q.isPending ? (
        <div aria-busy="true" data-state="loading" className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
          {Array.from({ length: 12 }, (_, i) => <div key={i} className="aspect-[2/3] animate-pulse rounded bg-[var(--border)]" />)}
          <p className="col-span-full text-sm text-[var(--muted)]">Loading the library. After a quiet spell the first load can take around ten seconds while the library index is rebuilt.</p>
        </div>
      ) : !data ? (
        <p data-state="error" className="rounded border border-[var(--danger)] px-3 py-2 text-[var(--danger)]">{resp?.error?.message ?? 'Could not load the library. Try again shortly.'}</p>
      ) : (
        <section aria-label="Library" className="flex flex-col gap-3">
          {resp?.stale || resp?.error ? <p className="text-xs text-[var(--warn)]">{resp.error ? 'Could not refresh. ' : ''}Showing data as of {formatClock(resp.fetchedAt)}.</p> : null}
          {resp && resp.degraded.length > 0 && <p className="rounded border border-[var(--warn)] px-3 py-2 text-sm text-[var(--warn)]">No answer from {resp.degraded.join(', ')}. This list may be incomplete.</p>}
          {data.items.length === 0 ? (
            <p data-state={resp && resp.degraded.length > 0 ? 'outage' : 'empty'} className="text-[var(--muted)]">{resp && resp.degraded.length > 0 ? 'The library cannot be read right now.' : search ? `No titles match “${search.q}”.` : 'No titles match these filters.'}</p>
          ) : (
            <ul data-state="data" className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
              {data.items.map((i, n) => {
                const target = itemTarget(i);
                const tile = (
                  <>
                    <PosterTile item={i} />
                    <span className="mt-1 block text-sm font-medium"><T>{i.title}</T></span>
                    <span className="block text-xs text-[var(--muted)]">{[i.year, i.kind].filter(Boolean).join(' · ')}</span>
                  </>
                );
                return (
                  <li key={`${i.kind}${i.title}${n}`} data-testid="tile">
                    {target ? (
                      <a href={here(withOpen(params, target))} onClick={(e) => { if (!(e.metaKey || e.ctrlKey || e.shiftKey || e.button)) { e.preventDefault(); navigate(here(withOpen(params, target))); } }}
                        className="block rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]">{tile}</a>
                    ) : (
                      // Nothing to look up by (no id): show what the library itself knows, no request needed.
                      <button type="button" onClick={() => setLocal(i)} className="block w-full rounded text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]">{tile}</button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {search ? <p className="text-sm text-[var(--muted)]"><bdi>{data.items.length} {data.items.length === 1 ? 'result' : 'results'} for</bdi> <T>{search.q}</T></p> : <nav aria-label="Pages" className="flex items-center justify-between text-sm">
            <span className="text-[var(--muted)]"><bdi>{data.total === 0 ? '' : `${data.offset + 1}–${data.offset + data.items.length} of ${data.total}`}</bdi></span>
            <span className="flex gap-2">
              <PageLink to={offset > 0 ? here(withOffset(params, Math.max(0, offset - LIBRARY_PAGE_SIZE))) : undefined}>Previous</PageLink>
              <PageLink to={data.hasMore ? here(withOffset(params, offset + LIBRARY_PAGE_SIZE)) : undefined}>Next</PageLink>
            </span>
          </nav>}
        </section>
      )}
      {open && <DetailsDialog target={open} onClose={() => navigate(here(withOpen(params, undefined)), true)} />}
      {local && !open && <DetailsDialog item={local} onClose={() => setLocal(undefined)} />}
    </>
  );
}

function PageLink({ to, children }: { to: string | undefined; children: string }) {
  const cls = 'rounded border border-[var(--border)] px-3 py-1.5 focus-visible:outline-2 focus-visible:outline-[var(--accent)]';
  if (!to) return <span aria-disabled="true" className={`${cls} opacity-40`}>{children}</span>;
  return <a href={to} onClick={(e) => { e.preventDefault(); navigate(to); }} className={cls}>{children}</a>;
}

const presenceLabel = (p: string): string =>
  p === 'jellyfin_only' ? 'Media server only' : p === 'arr_only' ? 'Not on the media server' : p === 'both' ? 'Media server and *arr' : p;

/** Opens a title: by `target` (asks the server), or from `item` alone when there is nothing to ask by. */
function DetailsDialog({ target, item, onClose }: { target?: OpenTarget; item?: LibraryItem; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const lookup = target && isLookup(target) ? target.lookup : undefined;
  const managed = target && !isLookup(target) ? target : undefined;
  const byId = useDetails(managed?.service, managed?.id);
  const byName = useTitle(lookup);
  const found = usePoster({ kind: item?.kind ?? '', title: item?.title ?? '', year: item?.year, ids: item?.ids ?? {} }, item !== undefined && item.poster === undefined);
  const poster = item?.poster ?? found.data?.data?.poster;
  const own: { isPending: false; data: Pick<PanelResponse<DetailsData>, 'data' | 'error'> } | undefined = item
    ? { isPending: false, data: { data: { kind: item.kind, title: item.title, ids: item.ids, presence: item.presence, ...(item.year !== undefined ? { year: item.year } : {}), ...(item.genres ? { genres: item.genres } : {}), ...(item.playback ? { playback: item.playback } : {}), ...(item.ratings ? { ratings: item.ratings } : {}), ...(poster ? { poster } : {}) } } }
    : undefined;
  const q = own ?? (lookup ? byName : byId);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => d?.close();
  }, []);
  const d = q.data?.data;
  return (
    <dialog ref={ref} aria-label="Details" onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className="m-auto w-[min(34rem,calc(100vw-2rem))] rounded-lg border border-[var(--border)] bg-[var(--surface)] p-0 text-[var(--text)] backdrop:bg-black/60">
      <div className="flex flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-lg font-semibold">{d ? <T>{d.title}</T> : 'Details'}{d?.year ? <span className="font-normal text-[var(--muted)]"> ({d.year})</span> : null}</h2>
          <button type="button" onClick={onClose} className="rounded border border-[var(--border)] px-2 py-1 text-sm focus-visible:outline-2 focus-visible:outline-[var(--accent)]">Close</button>
        </div>
        {q.isPending ? <p aria-busy="true" className="text-[var(--muted)]">Loading…</p>
          : !d ? <p className="text-[var(--danger)]">{q.data?.error?.message ?? 'Could not load this title.'}</p>
          : (
            <div className="flex gap-4">
              {d.poster && <img src={d.poster} alt="" referrerPolicy="no-referrer" className="aspect-[2/3] w-28 shrink-0 self-start rounded object-cover" />}
              <div className="flex min-w-0 flex-col gap-2 text-sm">
                {d.overview && <p><T>{d.overview}</T></p>}
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                  <dt className="text-[var(--muted)]">Kind</dt><dd><T>{d.kind}</T></dd>
                  {d.status && <><dt className="text-[var(--muted)]">Status</dt><dd><T>{d.status}</T></dd></>}
                  {d.monitored !== undefined && <><dt className="text-[var(--muted)]">Monitored</dt><dd>{d.monitored ? 'Yes' : 'No'}</dd></>}
                  {d.hasFile !== undefined && <><dt className="text-[var(--muted)]">On disk</dt><dd>{d.hasFile ? 'Yes' : 'No'}</dd></>}
                  {d.quality && <><dt className="text-[var(--muted)]">Quality</dt><dd><T>{d.quality}</T></dd></>}
                  {d.sizeBytes !== undefined && <><dt className="text-[var(--muted)]">Size</dt><dd>{formatBytes(d.sizeBytes)}</dd></>}
                  {imdbUrl(d.ids) && (
                    <><dt className="text-[var(--muted)]">Link</dt><dd><a href={imdbUrl(d.ids)} target="_blank" rel="noopener noreferrer" className="rounded underline focus-visible:outline-2 focus-visible:outline-[var(--accent)]">IMDb<span className="sr-only"> (opens in a new tab)</span></a></dd></>
                  )}
                  {d.presence && <><dt className="text-[var(--muted)]">In</dt><dd><T>{presenceLabel(d.presence)}</T></dd></>}
                  {d.playback && <><dt className="text-[var(--muted)]">Watched by</dt><dd><T>{d.playback.user}</T>: {d.playback.watched ? 'yes' : 'no'}{d.playback.playCount ? ` (${d.playback.playCount}×)` : ''}</dd></>}
                  {d.genres && d.genres.length > 0 && <><dt className="text-[var(--muted)]">Genres</dt><dd><T>{d.genres.join(', ')}</T></dd></>}
                  {d.ratings && Object.entries(d.ratings).map(([k, v]) => <><dt key={`k${k}`} className="text-[var(--muted)]">{k}</dt><dd key={`v${k}`}>{v}</dd></>)}
                </dl>
              </div>
            </div>
          )}
      </div>
    </dialog>
  );
}
