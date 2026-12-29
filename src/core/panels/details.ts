import { detailsItem, type DetailsData } from '../../shared/library.ts';
import { posterUrl } from './library.ts';

export const DETAILS_TTL_MS = 15 * 60_000;

export type DetailsTarget =
  | { ok: true; args: { service: string; instance?: string; id: string }; key: string }
  | { ok: false; error: string };

/** A row's `service` is an instance id (`radarr/hd`); the tool wants `service` and `instance` apart. */
export function parseDetailsTarget(serviceId: string, id: string): DetailsTarget {
  const m = /^([a-z][a-z0-9]{0,31})(?:\/([A-Za-z0-9_-]{1,32}))?$/.exec(serviceId);
  if (!m || !/^[A-Za-z0-9_.:-]{1,64}$/.test(id) || /^\.+$/.test(id)) return { ok: false, error: 'invalid service or id' };
  const service = m[1] as string;
  const instance = m[2];
  return {
    ok: true,
    args: { service, ...(instance ? { instance } : {}), id },
    key: `details:${serviceId}:${id}`,
  };
}

export function mapDetails(raw: unknown, cards: unknown): { data: DetailsData; degraded: string[] } {
  const parsed = detailsItem.parse(raw);
  // The card for THIS item: matched by ref, never by position.
  const items = (cards as { items?: unknown[] } | undefined)?.items;
  const mine = Array.isArray(items)
    ? (items as { ref?: { service?: unknown; id?: unknown }; poster?: unknown }[]).find(
        (c) => c?.ref && String(c.ref.service) === parsed.service && String(c.ref.id) === String(parsed.id),
      )
    : undefined;
  const poster = posterUrl(mine?.poster);
  return { data: poster ? { ...parsed, poster } : parsed, degraded: [] };
}
