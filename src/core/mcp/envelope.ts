import { z } from 'zod';

const envelopeShape = z.object({
  items: z.array(z.unknown()),
  total: z.number(),
  returned: z.number(),
  offset: z.number(),
  truncated: z.boolean().optional(),
  degraded: z.array(z.string()).default([]),
  counts: z.record(z.string(), z.unknown()).optional(),
  note: z.string().optional(),
});

export type ParsedEnvelope<T> = {
  items: T[];
  total: number;
  returned: number;
  offset: number;
  /** Another page exists when offset + returned < total. `truncated` is not used for this. */
  hasMore: boolean;
  /** Instances that did not answer. A short list with a non-empty `degraded` is an outage. */
  degraded: string[];
  counts?: Record<string, unknown>;
  note?: string;
  /** Rows that failed validation and were dropped. */
  dropped: number;
};

/**
 * Validate the shared list envelope and each row on its own: a bad row is dropped (and reported
 * through `onDrop`, which must not log row contents), never allowed to fail the whole panel.
 * Unknown fields are ignored.
 */
export function parseEnvelope<T>(raw: unknown, row: z.ZodType<T>, onDrop?: (reason: string) => void): ParsedEnvelope<T> {
  const env = envelopeShape.safeParse(raw);
  if (!env.success) throw new Error('Malformed list envelope from arr-mcp');
  const items: T[] = [];
  let dropped = 0;
  for (const item of env.data.items) {
    const r = row.safeParse(item);
    if (r.success) items.push(r.data);
    else {
      dropped++;
      onDrop?.(r.error.issues.map((i) => i.path.join('.') || '(row)').join(','));
    }
  }
  const { total, returned, offset, degraded, counts, note } = env.data;
  return {
    items, total, returned, offset,
    hasMore: offset + returned < total,
    degraded,
    ...(counts ? { counts } : {}),
    ...(note ? { note } : {}),
    dropped,
  };
}
