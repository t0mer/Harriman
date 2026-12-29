import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { parseEnvelope } from '../../src/core/mcp/envelope.ts';

const row = z.object({ service: z.string(), id: z.string() });
const env = (over: Record<string, unknown> = {}) => ({ items: [], total: 0, returned: 0, offset: 0, truncated: false, degraded: [], ...over });

describe('parseEnvelope', () => {
  it('keeps valid rows, drops and counts bad ones, ignores unknown fields', () => {
    const onDrop = vi.fn();
    const out = parseEnvelope(
      env({ items: [{ service: 'radarr', id: '1', extra: 'x' }, { service: 'radarr' }, 'junk', { service: 'radarr', id: '2' }], total: 4, returned: 4 }),
      row,
      onDrop,
    );
    expect(out.items).toEqual([{ service: 'radarr', id: '1' }, { service: 'radarr', id: '2' }]);
    expect(out.dropped).toBe(2);
    expect(onDrop).toHaveBeenCalledTimes(2);
  });
  it('reports another page from offset + returned < total, not from truncated', () => {
    expect(parseEnvelope(env({ total: 120, returned: 50, offset: 0, truncated: false }), row).hasMore).toBe(true);
    expect(parseEnvelope(env({ total: 120, returned: 20, offset: 100, truncated: true }), row).hasMore).toBe(false);
  });
  it('carries degraded instances and the note', () => {
    const out = parseEnvelope(env({ degraded: ['radarr/hd'], note: 'something' }), row);
    expect(out.degraded).toEqual(['radarr/hd']);
    expect(out.note).toBe('something');
  });
  it('treats a missing degraded as none, and a malformed envelope as an error', () => {
    const noDegraded: Record<string, unknown> = env();
    delete noDegraded['degraded'];
    expect(parseEnvelope(noDegraded, row).degraded).toEqual([]);
    expect(() => parseEnvelope({ items: 'nope' }, row)).toThrow(/envelope/i);
    expect(() => parseEnvelope(null, row)).toThrow(/envelope/i);
  });
});
