import { describe, expect, it } from 'vitest';
import { apiQuery, filtersFrom, openTarget, withOffset, withOpen } from '../../web/src/lib/libraryQuery.ts';

describe('library URL state', () => {
  it('reads only the known filters from the URL', () => {
    const f = filtersFrom(new URLSearchParams('kind=movie&genre=Drama&junk=1&open=radarr:3&kiosk=1&offset=40'));
    expect(f).toEqual({ kind: 'movie', genre: 'Drama' });
  });
  it('the API query carries the filters and the offset, nothing else', () => {
    expect(apiQuery(new URLSearchParams('kind=series&sort=title&offset=20&open=radarr:3&kiosk=1')).toString()).toBe('kind=series&sort=title&offset=20');
  });
  it('drops empty values and a zero offset', () => {
    expect(apiQuery(new URLSearchParams('kind=&genre=&offset=0')).toString()).toBe('');
  });
  it('changing a filter returns to the first page and keeps kiosk and the open title out of the way', () => {
    const next = withOffset(new URLSearchParams('kind=movie&offset=40&kiosk=1'), 0);
    expect(next.toString()).toBe('kind=movie&kiosk=1');
  });
  it('paging keeps the filters', () => {
    expect(withOffset(new URLSearchParams('kind=movie&sort=year'), 20).toString()).toBe('kind=movie&sort=year&offset=20');
  });
  it('opening a title keeps the page and filters so the link is shareable, closing removes only it', () => {
    const open = withOpen(new URLSearchParams('kind=movie&offset=20'), { service: 'radarr/hd', id: '3' });
    expect(open.get('open')).toBe('radarr/hd:3');
    expect(open.get('kind')).toBe('movie');
    expect(openTarget(open)).toEqual({ service: 'radarr/hd', id: '3' });
    expect(withOpen(open, undefined).toString()).toBe('kind=movie&offset=20');
  });
  it.each(['', 'radarr', ':3', 'radarr:', 'Radarr:3', 'a b:3', 'radarr:../x'])('ignores a malformed open value "%s"', (v) => {
    expect(openTarget(new URLSearchParams({ open: v }))).toBeUndefined();
  });
  it('an id may itself contain a colon', () => {
    expect(openTarget(new URLSearchParams({ open: 'plex:abc:123' }))).toEqual({ service: 'plex', id: 'abc:123' });
  });

  describe('a title found by name (one only the media server holds)', () => {
    const lookup = { lookup: { kind: 'movie' as const, title: 'Alien: 1979 & more', year: 1979, tmdb: '348' } };
    it('round-trips through the URL and keeps the page and filters', () => {
      const open = withOpen(new URLSearchParams('kind=movie&offset=20'), lookup);
      expect(open.get('open')).toBe('lookup');
      expect(open.get('kind')).toBe('movie');
      expect(openTarget(new URLSearchParams(open.toString()))).toEqual(lookup);
      expect(withOpen(open, undefined).toString()).toBe('kind=movie&offset=20');
    });
    it('is removed when the page changes, and never reaches the API query', () => {
      const open = withOpen(new URLSearchParams('offset=20'), lookup);
      expect(withOffset(open, 40).toString()).toBe('offset=40');
      expect(apiQuery(open).toString()).toBe('offset=20');
    });
    it('replaces a previously open title of either kind', () => {
      const a = withOpen(withOpen(new URLSearchParams(), { service: 'radarr', id: '3' }), lookup);
      expect(a.get('open')).toBe('lookup');
      const b = withOpen(a, { service: 'radarr', id: '4' });
      expect(b.toString()).toBe('open=radarr%3A4');
    });
    it.each([
      'open=lookup',
      'open=lookup&o_kind=artist&o_title=x&o_tmdb=1',
      'open=lookup&o_kind=movie&o_tmdb=1',
      'open=lookup&o_kind=movie&o_title=x',
      'open=lookup&o_kind=movie&o_title=x&o_tmdb=0',
      'open=lookup&o_kind=movie&o_title=x&o_tmdb=1&o_year=abc',
    ])('ignores a malformed lookup: %s', (qs) => {
      expect(openTarget(new URLSearchParams(qs))).toBeUndefined();
    });
  });
});

import { clearSavedFilters, loadFilters, saveFilters, withFilters } from '../../web/src/lib/libraryQuery.ts';

const memory = (initial: Record<string, string> = {}) => {
  const data = new Map(Object.entries(initial));
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k), data };
};

describe('remembered library filters', () => {
  it('saves and loads the filters', () => {
    const s = memory();
    saveFilters({ kind: 'movie', sort: 'title' }, s);
    expect(loadFilters(s)).toEqual({ kind: 'movie', sort: 'title' });
  });
  it('saving no filters forgets them', () => {
    const s = memory();
    saveFilters({ kind: 'movie' }, s);
    saveFilters({}, s);
    expect(loadFilters(s)).toEqual({});
    expect(s.data.size).toBe(0);
  });
  it('clearing forgets them', () => {
    const s = memory();
    saveFilters({ genre: 'Drama' }, s);
    clearSavedFilters(s);
    expect(loadFilters(s)).toEqual({});
  });
  it.each(['', 'not json', '[]', '"x"', 'null', '{"kind":5}', '{"bogus":"x"}'])('ignores a damaged value %j', (v) => {
    expect(loadFilters(memory({ 'harriman-library-filters': v }))).toEqual({});
  });
  it('only ever loads the known filters, as short strings', () => {
    const s = memory({ 'harriman-library-filters': JSON.stringify({ kind: 'movie', evil: 'x', open: 'radarr:1', offset: '40', genre: 'x'.repeat(500) }) });
    expect(loadFilters(s)).toEqual({ kind: 'movie' });
  });
  it('works when storage throws (private mode)', () => {
    const boom = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); }, removeItem: () => { throw new Error('denied'); } };
    expect(() => saveFilters({ kind: 'movie' }, boom)).not.toThrow();
    expect(loadFilters(boom)).toEqual({});
    expect(() => clearSavedFilters(boom)).not.toThrow();
  });
  it('withFilters puts them on the URL and keeps kiosk', () => {
    expect(withFilters(new URLSearchParams('kiosk=1'), { kind: 'movie', sort: 'year' }).toString()).toBe('kiosk=1&kind=movie&sort=year');
  });
});
