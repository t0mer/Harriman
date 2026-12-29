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

export function withOffset(p: URLSearchParams, offset: number): URLSearchParams {
  const q = new URLSearchParams(p);
  q.delete('open');
  if (offset > 0) q.set('offset', String(offset));
  else q.delete('offset');
  return q;
}

export type OpenTarget = { service: string; id: string };

export function withOpen(p: URLSearchParams, t: OpenTarget | undefined): URLSearchParams {
  const q = new URLSearchParams(p);
  if (t) q.set('open', `${t.service}:${t.id}`);
  else q.delete('open');
  return q;
}

/** `service:id`, where the service is an instance id such as `radarr/hd`. Anything else is ignored. */
export function openTarget(p: URLSearchParams): OpenTarget | undefined {
  const v = p.get('open');
  if (!v) return undefined;
  const i = v.indexOf(':');
  if (i < 1) return undefined;
  const service = v.slice(0, i);
  const id = v.slice(i + 1);
  if (!/^[a-z][a-z0-9]{0,31}(\/[A-Za-z0-9_-]{1,32})?$/.test(service)) return undefined;
  if (!/^[A-Za-z0-9_.:-]{1,64}$/.test(id) || /^\.+$/.test(id)) return undefined;
  return { service, id };
}
