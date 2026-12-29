import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { apiGet, ApiError } from '../api.ts';
import type { PanelId, PanelResponse, Meta } from '../../../src/shared/types.ts';
import { PANEL_TTL_MS } from '../../../src/shared/ttl.ts';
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

export const useLibrary = (query: string): UseQueryResult<PanelResponse<LibraryData>> =>
  useQuery({
    queryKey: ['library', query],
    queryFn: () => apiGet<PanelResponse<LibraryData>>(`/api/library${query ? `?${query}` : ''}`, true),
    refetchInterval: 15 * 60_000,
    placeholderData: (prev) => prev, // keep the old page visible while the next one loads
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
