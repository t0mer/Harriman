import { describe, expect, it } from 'vitest';
import { libraryKey, mapLibrary, parseLibraryQuery, posterUrl } from '../../src/core/panels/library.ts';
import { mapDetails, parseDetailsTarget } from '../../src/core/panels/details.ts';

const q = (s: string) => parseLibraryQuery(new URLSearchParams(s));

describe('library query validation', () => {
  it('defaults to a 20-item first page', () => {
    expect(q('')).toEqual({ ok: true, args: { limit: 20, offset: 0 } });
  });
  it('accepts every documented filter and passes them to arr-mcp with the right types', () => {
    const r = q('kind=series&monitored=true&has_file=false&watched=true&genre=Drama&year=2001&min_rating=7.5&sort=rating&offset=40');
    expect(r).toEqual({ ok: true, args: { limit: 20, offset: 40, kind: 'series', monitored: true, has_file: false, watched: true, genre: 'Drama', year: 2001, min_rating: 7.5, sort: 'rating' } });
  });
  it.each([
    'kind=podcast', 'sort=popularity', 'monitored=yes', 'has_file=1', 'year=abc', 'year=1700', 'year=3000', 'min_rating=11', 'min_rating=-1',
    'offset=-1', 'offset=1.5', 'offset=99999999', 'limit=500', 'query=alien', 'title=alien', 'genre=', `genre=${'x'.repeat(65)}`, 'service=radarr',
    'kind=movie&kind=series', 'sort=title&sort=year',
  ])('rejects %s', (s) => {
    expect(q(s).ok).toBe(false);
  });
  it('does not allow overriding the page size or sending unknown arguments (arr-mcp refuses them)', () => {
    expect(q('limit=100').ok).toBe(false);
  });
  it('the cache key is the same for equivalent queries and different for different ones', () => {
    const a = q('genre=Drama&kind=movie');
    const b = q('kind=movie&genre=Drama&offset=0');
    if (!a.ok || !b.ok) throw new Error('should parse');
    expect(libraryKey(a.args)).toBe(libraryKey(b.args));
    const c = q('kind=movie&genre=Comedy');
    if (!c.ok) throw new Error('should parse');
    expect(libraryKey(c.args)).not.toBe(libraryKey(a.args));
    expect(libraryKey(a.args)).toMatch(/^library:/);
  });
});

describe('poster hosts', () => {
  it.each(['https://image.tmdb.org/t/p/w342/a.jpg', 'https://artworks.thetvdb.com/banners/x.jpg'])('allows %s', (u) => expect(posterUrl(u)).toBe(u));
  it.each([
    'http://image.tmdb.org/a.jpg', 'https://evil.example/a.jpg', 'https://image.tmdb.org.evil.example/a.jpg', 'https://user@image.tmdb.org/a.jpg',
    'https://evilimage.tmdb.org/a.jpg', 'javascript:alert(1)', 'data:image/png;base64,AA', '//image.tmdb.org/a.jpg', '', 'not a url',
  ])('drops %s', (u) => expect(posterUrl(u)).toBeUndefined());
  it('drops non-strings', () => expect(posterUrl(42)).toBeUndefined());
});

const row = (id: string, title: string, extra: Record<string, unknown> = {}) => ({
  kind: 'movie', title, year: 2000, ids: { tmdb: 100 + Number(id) }, presence: 'both',
  acquisition: { service: 'radarr', id, monitored: true, hasFile: true }, ...extra,
});
const card = (id: string, poster: string, extra: Record<string, unknown> = {}) => ({ type: 'movie', title: `card ${id}`, ids: { tmdb: 100 + Number(id) }, poster, ref: { service: 'radarr', id }, ...extra });
const envelope = (items: unknown[]) => ({ items, total: 45, returned: items.length, offset: 20, degraded: [] });

describe('mapLibrary: card matching', () => {
  const P = (n: string) => `https://image.tmdb.org/t/p/w342/${n}.jpg`;
  it('matches by ref.service + ref.id, never by position (cards in a different order)', () => {
    const { data } = mapLibrary(envelope([row('1', 'A'), row('2', 'B'), row('3', 'C')]), { items: [card('3', P('c')), card('1', P('a')), card('2', P('b'))] }, () => {});
    expect(data.items.map((i) => [i.title, i.poster])).toEqual([['A', P('a')], ['B', P('b')], ['C', P('c')]]);
  });
  it('a missing card leaves that title without a poster and does not shift the others', () => {
    const { data } = mapLibrary(envelope([row('1', 'A'), row('2', 'B'), row('3', 'C')]), { items: [card('1', P('a')), card('3', P('c'))] }, () => {});
    expect(data.items.map((i) => i.poster)).toEqual([P('a'), undefined, P('c')]);
  });
  it('falls back to the tmdb id for a film and the tvdb id for a series', () => {
    const film = row('1', 'Film', { acquisition: undefined });
    const show = { kind: 'series', title: 'Show', ids: { tvdb: 555 }, presence: 'both' };
    const cards = { items: [{ type: 'movie', ids: { tmdb: 101 }, poster: P('f'), ref: { service: 'x', id: '9' } }, { type: 'series', ids: { tvdb: 555 }, poster: 'https://artworks.thetvdb.com/s.jpg', ref: { service: 'sonarr', id: '77' } }] };
    const { data } = mapLibrary(envelope([film, show]), cards, () => {});
    expect(data.items[0]?.poster).toBe(P('f'));
    expect(data.items[1]?.poster).toBe('https://artworks.thetvdb.com/s.jpg');
  });
  it('the same numeric id on a film and a series is not confused', () => {
    const film = row('1', 'Film', { acquisition: undefined, ids: { tmdb: 7 } });
    const show = { kind: 'series', title: 'Show', ids: { tvdb: 7 }, presence: 'both' };
    const cards = { items: [{ type: 'series', ids: { tvdb: 7 }, poster: P('show'), ref: { service: 'sonarr', id: '1' } }] };
    const { data } = mapLibrary(envelope([film, show]), cards, () => {});
    expect(data.items[0]?.poster).toBeUndefined();
    expect(data.items[1]?.poster).toBe(P('show'));
  });
  it('a card whose poster is on a foreign host gives a plain tile', () => {
    const { data } = mapLibrary(envelope([row('1', 'A')]), { items: [card('1', 'https://evil.example/p.jpg')] }, () => {});
    expect(data.items[0]?.poster).toBeUndefined();
  });
  it('works with no cards at all (artists, books, or a client that did not declare UI support)', () => {
    const { data } = mapLibrary(envelope([row('1', 'A')]), undefined, () => {});
    expect(data.items).toHaveLength(1);
    expect(data.items[0]).not.toHaveProperty('poster');
  });
  it('reports paging from offset + returned < total', () => {
    const { data } = mapLibrary(envelope([row('1', 'A')]), undefined, () => {});
    expect(data).toMatchObject({ total: 45, offset: 20, hasMore: true });
  });
  it('a malformed card is ignored without failing the page', () => {
    const { data } = mapLibrary(envelope([row('1', 'A')]), { items: [null, 'x', { ref: 5 }, card('1', P('a'))] }, () => {});
    expect(data.items[0]?.poster).toBe(P('a'));
  });
  it('strips untrusted markup only by leaving text alone: a <script> title stays a plain string', () => {
    const { data } = mapLibrary(envelope([row('1', '<script>alert(1)</script>')]), undefined, () => {});
    expect(data.items[0]?.title).toBe('<script>alert(1)</script>');
  });
});

describe('nested nulls and poster normalisation', () => {
  it('a null inside a nested object does not drop the row', () => {
    const r = row('1', 'A', { acquisition: { service: 'radarr', id: '1', quality: null, sizeBytes: null }, ids: { tmdb: 101, tvdb: null }, ratings: { tmdb: 7, imdb: null } });
    const { data } = mapLibrary(envelope([r]), undefined, () => { throw new Error('row dropped'); });
    expect(data.items).toHaveLength(1);
    expect(data.items[0]?.acquisition).toEqual({ service: 'radarr', id: '1' });
    expect(data.items[0]?.ids).toEqual({ tmdb: 101 });
  });
  it('returns the normalised URL, not the raw string', () => {
    expect(posterUrl('https://IMAGE.tmdb.org/t/p/a.jpg')).toBe('https://image.tmdb.org/t/p/a.jpg');
    expect(posterUrl(' https://image.tmdb.org/a.jpg')).toBe('https://image.tmdb.org/a.jpg');
    // A backslash is a path separator for https, so this stays on the allowed host; the normalised URL is what is returned.
    expect(posterUrl('https://image.tmdb.org\\@evil.example/a.jpg')).toBe('https://image.tmdb.org/@evil.example/a.jpg');
    expect(posterUrl('https://image.tmdb.org:8443/a.jpg')).toBeUndefined();
  });
});

describe('details target', () => {
  it('splits an instance id into service type and instance', () => {
    expect(parseDetailsTarget('radarr/hd', '12')).toEqual({ ok: true, args: { service: 'radarr', instance: 'hd', id: '12' }, key: 'details:radarr/hd:12' });
  });
  it('omits instance when the id has no slash', () => {
    expect(parseDetailsTarget('radarr', '12')).toEqual({ ok: true, args: { service: 'radarr', id: '12' }, key: 'details:radarr:12' });
  });
  it.each([['radarr/hd/x', '1'], ['', '1'], ['Radarr', '1'], ['radarr', ''], ['radarr', 'a b'], ['radarr', '../x'], ['radarr', 'x'.repeat(65)], ['rad arr', '1'], ['radarr/', '1'], ['/hd', '1']])('rejects %s / %s', (s, i) => {
    expect(parseDetailsTarget(s, i).ok).toBe(false);
  });
});

describe('mapDetails', () => {
  const raw = { service: 'radarr', kind: 'movie', id: '3', title: 'Demo', year: 2002, overview: 'o', monitored: true, hasFile: true, path: '/media/secret', tags: [], ids: { tmdb: 1 }, ratings: { tmdb: 7 }, quality: null };
  it('keeps the documented fields, drops the server path and nulls', () => {
    const { data } = mapDetails(raw, undefined);
    expect(data).toMatchObject({ service: 'radarr', id: '3', title: 'Demo', overview: 'o', hasFile: true });
    expect(JSON.stringify(data)).not.toContain('/media/secret');
    expect(data).not.toHaveProperty('quality');
  });
  it('takes the poster from the card that matches the requested item, never just the first', () => {
    const cards = { items: [
      { ref: { service: 'radarr', id: '99' }, poster: 'https://image.tmdb.org/t/p/other.jpg' },
      { ref: { service: 'radarr', id: '3' }, poster: 'https://image.tmdb.org/t/p/mine.jpg' },
    ] };
    expect(mapDetails(raw, cards).data.poster).toBe('https://image.tmdb.org/t/p/mine.jpg');
    expect(mapDetails(raw, { items: [{ ref: { service: 'radarr', id: '99' }, poster: 'https://image.tmdb.org/t/p/other.jpg' }] }).data).not.toHaveProperty('poster');
  });
  it('takes the poster from the card only when it is on an allowed host', () => {
    const ok = mapDetails(raw, { items: [{ ref: { service: 'radarr', id: '3' }, poster: 'https://image.tmdb.org/t/p/w342/a.jpg' }] });
    expect(ok.data.poster).toBe('https://image.tmdb.org/t/p/w342/a.jpg');
    expect(mapDetails(raw, { items: [{ ref: { service: 'radarr', id: '3' }, poster: 'https://evil.example/a.jpg' }] }).data).not.toHaveProperty('poster');
  });
  it('rejects a response that is not an item', () => {
    expect(() => mapDetails({ nope: 1 }, undefined)).toThrow();
  });
});
