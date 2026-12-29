import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { apiGet, ApiError } from '../api.ts';
import type { PanelId, PanelResponse, Meta } from '../../../src/shared/types.ts';
import { LIBRARY_TTL_MS, PANEL_TTL_MS } from '../../../src/shared/ttl.ts';
import type { LibraryData, DetailsData } from '../../../src/shared/library.ts';
import type { ListData } from '../../../src/shared/rows.ts';

export const useMeta = (): UseQueryResult<Meta> =>
  useQuery({ queryKey: ['meta'], queryFn: () => apiGet<Meta>('/api/meta'), refetchInterval: 60_000 });

/** A panel answers 502 with a body when it has no data; that body is still the answer. */
export const usePanel = <T,>(id: PanelId, enabled = true): UseQueryResult<PanelResponse<T>> =>
  useQuery({
    queryKey: ['panel', id],
    queryFn: () => apiGet<PanelResponse<T>>(`/api/panels/${id}`, true),
    refetchInterval: PANEL_TTL_MS[id],
    enabled,
  });

export const useLibrary = (query: string, enabled = true): UseQueryResult<PanelResponse<LibraryData>> =>
  useQuery({
    queryKey: ['library', query],
    queryFn: () => apiGet<PanelResponse<LibraryData>>(`/api/library${query ? `?${query}` : ''}`, true),
    refetchInterval: LIBRARY_TTL_MS,
    enabled,
    placeholderData: (prev) => prev, // keep the old page visible while the next one loads
  });

export const useSearch = (query: string, enabled: boolean): UseQueryResult<PanelResponse<LibraryData>> =>
  useQuery({
    queryKey: ['search', query],
    queryFn: () => apiGet<PanelResponse<LibraryData>>(`/api/search?${query}`, true),
    staleTime: 60_000,
    enabled,
    retry: false,
    placeholderData: (prev) => prev,
  });

export const useDetails = (serviceId: string | undefined, id: string | undefined): UseQueryResult<PanelResponse<DetailsData>> =>
  useQuery({
    queryKey: ['details', serviceId, id],
    queryFn: () => apiGet<PanelResponse<DetailsData>>(`/api/details/${encodeURIComponent(serviceId ?? '')}/${encodeURIComponent(id ?? '')}`, true),
    enabled: serviceId !== undefined && id !== undefined,
    refetchInterval: 15 * 60_000,
  });

export type List<T> = ListData<T>;
export { ApiError };

type PosterWant = { kind: string; title: string; year?: number | undefined; ids: Record<string, string | number> };

const idOf = (v: string | number | undefined): string | undefined => (v !== undefined && /^[1-9][0-9]{0,9}$/.test(String(v)) ? String(v) : undefined);

/**
 * A poster for a title that came without one (a media-server-only title). Asked of the server,
 * which finds it through arr-mcp and caches it for a day, so there is nothing to poll or retry.
 */
export function usePoster(want: PosterWant, enabled: boolean): UseQueryResult<PanelResponse<{ poster?: string }>> {
  const tmdb = idOf(want.ids['tmdb']);
  const tvdb = idOf(want.ids['tvdb']);
  const ok = enabled && (want.kind === 'movie' || want.kind === 'series') && (tmdb !== undefined || tvdb !== undefined);
  const params = new URLSearchParams({ kind: want.kind, title: want.title.slice(0, 200) });
  if (want.year !== undefined && want.year >= 1850 && want.year <= 2100) params.set('year', String(want.year));
  if (tmdb) params.set('tmdb', tmdb);
  if (tvdb) params.set('tvdb', tvdb);
  return useQuery({
    queryKey: ['poster', want.kind, tmdb, tvdb],
    queryFn: () => apiGet<PanelResponse<{ poster?: string }>>(`/api/poster?${params.toString()}`, true),
    enabled: ok,
    staleTime: 24 * 60 * 60_000,
    refetchInterval: false,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

/** One title found by name and ids (one only the media server holds), cached by the server. */
export function useTitle(t: { kind: string; title: string; year?: number | undefined; tmdb?: string | undefined; tvdb?: string | undefined } | undefined): UseQueryResult<PanelResponse<DetailsData>> {
  const params = new URLSearchParams({ kind: t?.kind ?? '', title: t?.title ?? '' });
  if (t?.year !== undefined) params.set('year', String(t.year));
  if (t?.tmdb) params.set('tmdb', t.tmdb);
  if (t?.tvdb) params.set('tvdb', t.tvdb);
  return useQuery({
    queryKey: ['title', t?.kind, t?.tmdb, t?.tvdb],
    queryFn: () => apiGet<PanelResponse<DetailsData>>(`/api/title?${params.toString()}`, true),
    enabled: t !== undefined,
    refetchInterval: 15 * 60_000,
  });
}

/**
 * Asks for the first library page once, as soon as the app opens, so arr-mcp rebuilds its library
 * index in the background instead of while someone waits on the Library page. Skipped there.
 */
export function usePrefetchLibrary(skip: boolean): void {
  const client = useQueryClient();
  const done = useRef(false);
  useEffect(() => {
    if (skip || done.current) return;
    done.current = true;
    void client.prefetchQuery({ queryKey: ['library', ''], queryFn: () => apiGet<PanelResponse<LibraryData>>('/api/library', true), staleTime: LIBRARY_TTL_MS });
  }, [client, skip]);
}
