import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createGateway, type Gateway } from '../../src/core/mcp/gateway.ts';
import { PANELS } from '../../src/core/panels/index.ts';
import type { PanelId } from '../../src/shared/types.ts';
import { startStack, type Stack } from '../fixtures/stack/stack.ts';

let stack: Stack;
let gw: Gateway;
beforeAll(async () => {
  stack = await startStack();
  gw = createGateway({ url: stack.url, token: stack.token, timeoutMs: 8000, version: 'test' });
});
afterAll(async () => { await gw?.close(); await stack?.stop(); });

const load = async (id: PanelId) => {
  const def = PANELS[id] as unknown as { tool: never; args(): Record<string, unknown>; map(r: unknown, d: (x: string) => void): { data: { items: Record<string, unknown>[] }; degraded: string[] } };
  const res = await gw.call(def.tool, def.args());
  const onDrop = vi.fn();
  return { raw: res.data, mapped: def.map(res.data, onDrop), onDrop };
};

describe('row shapes against a real arr-mcp (Radarr-backed panels)', () => {
  const expected: Record<string, Record<string, unknown>> = {
    queue: { service: 'radarr', title: 'Fixture.Film.01.2000.1080p', status: 'downloading', sizeBytes: 8e9, remainingBytes: 4e9, etaSeconds: 600 },
    calendar: { service: 'radarr', kind: 'movie', title: 'Sample Picture 02', hasFile: false },
    history: { service: 'radarr', event: 'grabbed', title: 'Fixture.Film.01', quality: 'Bluray-1080p' },
    missing: { service: 'radarr', kind: 'movie', title: 'Sample Picture 03', monitored: true },
    upgradable: { service: 'radarr', kind: 'movie', title: 'Sample Picture 04', monitored: true },
  };
  it.each(Object.keys(expected) as (keyof typeof expected & PanelId)[])('%s rows validate, none dropped, with the real values', async (id) => {
    const { mapped, onDrop } = await load(id);
    expect(onDrop).not.toHaveBeenCalled();
    expect(mapped.degraded).toEqual([]);
    expect(mapped.data.items[0]).toMatchObject(expected[id]!);
  });
});
