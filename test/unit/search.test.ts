import { describe, expect, it } from 'vitest';
import { McpCallError } from '../../src/core/mcp/errors.ts';
import type { Gateway } from '../../src/core/mcp/gateway.ts';
import { mapSearch, parseSearchQuery } from '../../src/core/panels/search.ts';
import { ORIGIN, TEST_PASS, TEST_USER } from '../shared/auth.ts';
import { makeApp } from './testApp.ts';

const q = (s: string) => parseSearchQuery(new URLSearchParams(s));

describe('parseSearchQuery', () => {
  it('trims the text and keys the cache by the lower-cased query and kind', () => {
    expect(q('q=%20Stargate%20')).toMatchObject({ ok: true, args: { query: 'Stargate', limit: 40 }, key: 'library:search::stargate' });
    expect(q('q=Dark&kind=series')).toMatchObject({ ok: true, args: { query: 'Dark', kind: 'series' }, key: 'library:search:series:dark' });
  });
  it.each(['', 'q=', 'q=%20%20', `q=${'a'.repeat(101)}`, 'q=a%00b', 'q=x&kind=artist', 'q=x&bogus=1', 'q=x&q=y', 'q=x&kind=movie&kind=series'])('rejects %j', (s) => {
    expect(q(s).ok).toBe(false);
  });
  it('accepts Hebrew and punctuation', () => {
    expect(q(`q=${encodeURIComponent("כלבים & חתולים: 2'")}`).ok).toBe(true);
  });
});

const hit = (over: Record<string, unknown>) => ({ service: 'plex', source: 'library', kind: 'movie', id: '1', title: 'Alien', year: 1979, ids: { tmdb: 348 }, ...over });
const card = (over: Record<string, unknown>) => ({ type: 'movie', ids: { tmdb: 348 }, poster: 'https://image.tmdb.org/t/p/w342/a.jpg', ...over });
const drop = () => {};

describe('mapSearch', () => {
  it('maps a media-server hit to a library item and a managed hit to one with its *arr', () => {
    const r = mapSearch({ items: [hit({}), hit({ service: 'radarr/Parents', id: '7', title: 'Other', ids: { tmdb: 5 }, monitored: true, hasFile: false })], total: 2, returned: 2, offset: 0, degraded: [] }, undefined, drop).data;
    expect(r.items[0]).toMatchObject({ kind: 'movie', title: 'Alien', year: 1979, presence: 'jellyfin_only' });
    expect(r.items[0]?.acquisition).toBeUndefined();
    expect(r.items[1]).toMatchObject({ presence: 'arr_only', acquisition: { service: 'radarr/Parents', id: '7', monitored: true, hasFile: false } });
    expect(r).toMatchObject({ total: 2, hasMore: false, offset: 0 });
  });
  it('merges the same title found in an *arr and on the media server into one tile', () => {
    const r = mapSearch({ items: [hit({ service: 'radarr', id: '9', ids: { tmdb: 348, imdb: 'tt0078748' }, monitored: true }), hit({ ids: { tmdb: 348, tvdb: 77 } })], total: 2, returned: 2, offset: 0, degraded: [] }, undefined, drop).data;
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toMatchObject({ presence: 'both', acquisition: { service: 'radarr', id: '9' }, ids: { tmdb: 348, imdb: 'tt0078748', tvdb: 77 } });
  });
  it('does not merge different titles or different kinds', () => {
    const r = mapSearch({ items: [hit({}), hit({ id: '2', kind: 'series', ids: { tvdb: 348 }, title: 'Alien' }), hit({ id: '3', title: 'Aliens', ids: { tmdb: 679 } })], total: 3, returned: 3, offset: 0, degraded: [] }, undefined, drop).data;
    expect(r.items).toHaveLength(3);
  });
  it('takes each poster from its own card by id, never by position', () => {
    const r = mapSearch({ items: [hit({ ids: { tmdb: 679 }, title: 'Aliens' }), hit({})], total: 2, returned: 2, offset: 0, degraded: [] }, { items: [card({}), card({ ids: { tmdb: 679 }, poster: 'https://image.tmdb.org/t/p/w342/b.jpg' })] }, drop).data;
    expect(r.items[0]?.poster).toBe('https://image.tmdb.org/t/p/w342/b.jpg');
    expect(r.items[1]?.poster).toBe('https://image.tmdb.org/t/p/w342/a.jpg');
  });
  it('drops a malformed hit without failing the search', () => {
    const dropped: string[] = [];
    const r = mapSearch({ items: [hit({}), { nonsense: true }], total: 2, returned: 2, offset: 0, degraded: [] }, undefined, (x) => dropped.push(x)).data;
    expect(r.items).toHaveLength(1);
    expect(dropped).toHaveLength(1);
  });
});

const gw = (impl: Gateway['call']): Gateway => ({ call: impl, listTools: async () => [], close: async () => {} });
async function signedIn(gateway: Gateway) {
  const { app } = makeApp({ gateway });
  const res = await app.request(`${ORIGIN}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-test-ip': '198.51.100.9' }, body: JSON.stringify({ username: TEST_USER, password: TEST_PASS }) });
  const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0] as string;
  return (path: string) => app.request(`${ORIGIN}${path}`, { headers: { cookie } });
}

describe('GET /api/search', () => {
  it('calls search_media once, caches the answer, and returns library items', async () => {
    const calls: unknown[] = [];
    const get = await signedIn(gw(async (tool, args) => { calls.push([tool, args]); return { data: { items: [hit({})], total: 1, returned: 1, offset: 0, degraded: [] } }; }));
    const a = await get('/api/search?q=Alien');
    expect(a.status).toBe(200);
    expect(await a.json()).toMatchObject({ data: { items: [{ title: 'Alien' }], total: 1 }, stale: false });
    await get('/api/search?q=alien'); // same query, different case: the cached answer
    expect(calls).toEqual([['search_media', { query: 'Alien', limit: 40 }]]);
  });
  it('is 400 for a bad query without calling arr-mcp, 502 when arr-mcp fails, and needs a session', async () => {
    let n = 0;
    const get = await signedIn(gw(async () => { n++; throw new McpCallError('arr_mcp_unreachable', 'down'); }));
    expect((await get('/api/search?q=')).status).toBe(400);
    expect(n).toBe(0);
    const r = await get('/api/search?q=Alien');
    expect(r.status).toBe(502);
    expect(await r.json()).toMatchObject({ error: { kind: 'arr_mcp_unreachable' } });
    const { app } = makeApp({ gateway: gw(async () => ({ data: {} })) });
    expect((await app.request(`${ORIGIN}/api/search?q=x`)).status).toBe(401);
  });
});
