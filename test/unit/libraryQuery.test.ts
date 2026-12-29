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
});
