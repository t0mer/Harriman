import { describe, expect, it } from 'vitest';
import { McpCallError } from '../../src/core/mcp/errors.ts';
import type { Gateway } from '../../src/core/mcp/gateway.ts';
import { mapTitleDetails, parseTitleQuery } from '../../src/core/panels/titleDetails.ts';
import { ORIGIN, TEST_PASS, TEST_USER } from '../shared/auth.ts';
import { makeApp } from './testApp.ts';

const q = (s: string) => parseTitleQuery(new URLSearchParams(s));

describe('parseTitleQuery', () => {
  it('asks get_media_details by title (and year) and keys the cache by ids', () => {
    expect(q('kind=movie&title=Alien&year=1979&tmdb=348')).toMatchObject({
      ok: true, args: { query: 'Alien 1979' }, key: 'details:title:movie:tmdb=348:tvdb=', want: { kind: 'movie', tmdb: '348' },
    });
  });
  it.each(['', 'kind=movie&title=x', 'kind=artist&title=x&tmdb=1', 'kind=movie&title=x&tmdb=1&bogus=1', 'kind=movie&title=x&tmdb=abc'])('rejects %j', (s) => {
    expect(q(s).ok).toBe(false);
  });
});

const merged = (over: Record<string, unknown> = {}) => ({
  kind: 'movie', title: 'Alien', year: 1979, genres: ['Horror'], ids: { imdb: 'tt0078748', tmdb: 348 },
  playback: { user: 'alice', watched: true, playCount: 2 }, ratings: { imdb: 8.5 }, presence: 'jellyfin_only', ...over,
});
const card = (over: Record<string, unknown> = {}) => ({ type: 'movie', ids: { tmdb: 348 }, poster: 'https://image.tmdb.org/t/p/w342/a.jpg', overview: 'A crew meets something.', ...over });
const want = { kind: 'movie' as const, tmdb: '348' };

describe('mapTitleDetails', () => {
  it('maps the merged record of a media-server-only title, with the poster and overview of its own card', () => {
    const r = mapTitleDetails(merged(), { items: [card({ ids: { tmdb: 1 }, overview: 'wrong' }), card()] }, want).data;
    expect(r).toMatchObject({ kind: 'movie', title: 'Alien', year: 1979, genres: ['Horror'], presence: 'jellyfin_only', playback: { user: 'alice', watched: true, playCount: 2 }, poster: 'https://image.tmdb.org/t/p/w342/a.jpg', overview: 'A crew meets something.' });
    expect(r.service).toBeUndefined();
  });
  it('works without any card', () => {
    expect(mapTitleDetails(merged(), undefined, want).data).toMatchObject({ title: 'Alien' });
    expect(mapTitleDetails(merged(), undefined, want).data.poster).toBeUndefined();
  });
  it('refuses a record that is a different title than the ids asked for', () => {
    expect(() => mapTitleDetails(merged({ ids: { tmdb: 999 } }), undefined, want)).toThrow();
    expect(() => mapTitleDetails(merged({ kind: 'series' }), undefined, want)).toThrow();
  });
  it('drops a poster from another host', () => {
    expect(mapTitleDetails(merged(), { items: [card({ poster: 'https://evil.example/x.jpg' })] }, want).data.poster).toBeUndefined();
  });
});

const gw = (impl: Gateway['call']): Gateway => ({ call: impl, listTools: async () => [], close: async () => {} });
async function signedIn(gateway: Gateway) {
  const { app } = makeApp({ gateway });
  const res = await app.request(`${ORIGIN}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-test-ip': '198.51.100.8' }, body: JSON.stringify({ username: TEST_USER, password: TEST_PASS }) });
  const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0] as string;
  return (path: string) => app.request(`${ORIGIN}${path}`, { headers: { cookie } });
}

describe('GET /api/title', () => {
  it('calls get_media_details with the title as the query, caches, and answers the details', async () => {
    const calls: unknown[] = [];
    const get = await signedIn(gw(async (tool, args) => { calls.push([tool, args]); return { data: merged(), cards: { items: [card()] } }; }));
    const url = '/api/title?kind=movie&title=Alien&year=1979&tmdb=348';
    const a = await get(url);
    expect(a.status).toBe(200);
    expect(await a.json()).toMatchObject({ data: { title: 'Alien', presence: 'jellyfin_only' }, stale: false });
    await get(url);
    expect(calls).toEqual([['get_media_details', { query: 'Alien 1979' }]]);
  });
  it('is 400 without an id, and 502 when arr-mcp has no such title', async () => {
    const get = await signedIn(gw(async () => { throw new McpCallError('tool_error', 'no such title'); }));
    expect((await get('/api/title?kind=movie&title=Alien')).status).toBe(400);
    const r = await get('/api/title?kind=movie&title=Alien&tmdb=348');
    expect(r.status).toBe(502);
    expect(await r.json()).toMatchObject({ error: { kind: 'tool_error' } });
  });
});
