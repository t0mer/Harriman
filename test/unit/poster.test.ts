import { describe, expect, it } from 'vitest';
import { McpCallError } from '../../src/core/mcp/errors.ts';
import type { Gateway } from '../../src/core/mcp/gateway.ts';
import { mapPoster, parsePosterQuery } from '../../src/core/panels/poster.ts';
import { ORIGIN, TEST_PASS, TEST_USER } from '../shared/auth.ts';
import { makeApp } from './testApp.ts';

const q = (s: string) => parsePosterQuery(new URLSearchParams(s));

describe('parsePosterQuery', () => {
  it('builds a discover search and a key from the ids, not the title', () => {
    const r = q('kind=movie&title=Alien&year=1979&tmdb=348');
    expect(r).toMatchObject({ ok: true, args: { query: 'Alien 1979', source: 'discover', kind: 'movie' }, key: 'poster:movie:tmdb=348:tvdb=' });
    expect(q('kind=movie&title=Alien&tmdb=348')).toMatchObject({ ok: true, args: { query: 'Alien' } });
    expect(q('kind=series&title=Dark&tvdb=334824&tmdb=70523')).toMatchObject({ ok: true, key: 'poster:series:tmdb=70523:tvdb=334824' });
  });
  it.each([
    ['', 'no kind'],
    ['kind=artist&title=x&tmdb=1', 'unsupported kind'],
    ['kind=movie&tmdb=1', 'no title'],
    ['kind=movie&title=&tmdb=1', 'empty title'],
    ['kind=movie&title=x', 'no id: a match by position or title alone could show the wrong poster'],
    ['kind=movie&title=x&tmdb=0', 'zero id'],
    ['kind=movie&title=x&tmdb=-3', 'negative id'],
    ['kind=movie&title=x&tmdb=1.5', 'fraction'],
    ['kind=movie&title=x&tmdb=99999999999', 'huge id'],
    ['kind=movie&title=x&tmdb=1&year=1700', 'year out of range'],
    ['kind=movie&title=x&tmdb=1&year=abc', 'bad year'],
    [`kind=movie&title=${'a'.repeat(201)}&tmdb=1`, 'title too long'],
    ['kind=movie&title=a%00b&tmdb=1', 'control character'],
    ['kind=movie&title=x&tmdb=1&source=library', 'unknown param'],
    ['kind=movie&kind=series&title=x&tmdb=1', 'repeated param'],
  ])('rejects %s (%s)', (s) => {
    expect(q(s).ok).toBe(false);
  });
});

const card = (over: Record<string, unknown>) => ({ type: 'movie', poster: 'https://image.tmdb.org/t/p/w342/a.jpg', ids: { tmdb: 1 }, ...over });
const want = (over: Record<string, unknown> = {}) => ({ kind: 'movie' as const, tmdb: '348', ...over });

describe('mapPoster', () => {
  it('takes the poster of the card whose id matches, never the first card', () => {
    const cards = { items: [card({ ids: { tmdb: 1 }, poster: 'https://image.tmdb.org/t/p/w342/wrong.jpg' }), card({ ids: { tmdb: 348 }, poster: 'https://image.tmdb.org/t/p/w342/right.jpg' })] };
    expect(mapPoster(cards, want()).data).toEqual({ poster: 'https://image.tmdb.org/t/p/w342/right.jpg' });
  });
  it('has no poster when no card matches or the matching card has none', () => {
    expect(mapPoster({ items: [card({ ids: { tmdb: 1 } })] }, want()).data).toEqual({});
    expect(mapPoster({ items: [card({ ids: { tmdb: 348 }, poster: undefined })] }, want()).data).toEqual({});
    expect(mapPoster(undefined, want()).data).toEqual({});
    expect(mapPoster({ items: 'nope' }, want()).data).toEqual({});
  });
  it('matches a series by tvdb first, then tmdb, and never across kinds', () => {
    const s = card({ type: 'series', ids: { tvdb: 9, tmdb: 5 }, poster: 'https://artworks.thetvdb.com/banners/p.jpg' });
    expect(mapPoster({ items: [s] }, { kind: 'series', tvdb: '9' }).data.poster).toContain('thetvdb.com');
    expect(mapPoster({ items: [s] }, { kind: 'series', tmdb: '5' }).data.poster).toContain('thetvdb.com');
    expect(mapPoster({ items: [card({ type: 'series', ids: { tmdb: 348 } })] }, want()).data).toEqual({});
  });
  it('drops a poster that is not from TMDB or TheTVDB', () => {
    expect(mapPoster({ items: [card({ ids: { tmdb: 348 }, poster: 'https://evil.example/p.jpg' })] }, want()).data).toEqual({});
    expect(mapPoster({ items: [card({ ids: { tmdb: 348 }, poster: 'http://image.tmdb.org/p.jpg' })] }, want()).data).toEqual({});
  });
});

const gw = (impl: Gateway['call']): Gateway => ({ call: impl, listTools: async () => [], close: async () => {} });
async function signedIn(gateway: Gateway) {
  const { app } = makeApp({ gateway });
  const res = await app.request(`${ORIGIN}/api/login`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-test-ip': '198.51.100.6' },
    body: JSON.stringify({ username: TEST_USER, password: TEST_PASS }),
  });
  const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0] as string;
  return (path: string) => app.request(`${ORIGIN}${path}`, { headers: { cookie } });
}

describe('GET /api/poster', () => {
  it('searches arr-mcp once, answers with the matched poster, and serves repeats from the cache', async () => {
    const calls: unknown[] = [];
    const get = await signedIn(gw(async (tool, args) => {
      calls.push([tool, args]);
      return { data: {}, cards: { items: [card({ ids: { tmdb: 348 }, poster: 'https://image.tmdb.org/t/p/w342/alien.jpg' })] } };
    }));
    const url = '/api/poster?kind=movie&title=Alien&year=1979&tmdb=348';
    const a = await get(url);
    expect(a.status).toBe(200);
    expect(await a.json()).toMatchObject({ data: { poster: 'https://image.tmdb.org/t/p/w342/alien.jpg' }, stale: false });
    await get(url);
    expect(calls).toEqual([['search_media', { query: 'Alien 1979', source: 'discover', kind: 'movie' }]]);
  });
  it('is 400 for a bad query and never calls arr-mcp', async () => {
    let n = 0;
    const get = await signedIn(gw(async () => { n++; return { data: {} }; }));
    expect((await get('/api/poster?kind=movie&title=Alien')).status).toBe(400);
    expect(n).toBe(0);
  });
  it('is 502 with an error kind when arr-mcp cannot answer, with no snapshot', async () => {
    const get = await signedIn(gw(async () => { throw new McpCallError('arr_mcp_unreachable', 'down'); }));
    const r = await get('/api/poster?kind=movie&title=Alien&tmdb=348');
    expect(r.status).toBe(502);
    expect(await r.json()).toMatchObject({ error: { kind: 'arr_mcp_unreachable' } });
  });
  it('needs a session', async () => {
    const { app } = makeApp({ gateway: gw(async () => ({ data: {} })) });
    expect((await app.request(`${ORIGIN}/api/poster?kind=movie&title=x&tmdb=1`)).status).toBe(401);
  });
});
