import { describe, expect, it } from 'vitest';
import { imdbUrl } from '../../web/src/lib/links.ts';

describe('imdbUrl', () => {
  it('links a real IMDb title id', () => {
    expect(imdbUrl({ imdb: 'tt0078748' })).toBe('https://www.imdb.com/title/tt0078748/');
    expect(imdbUrl({ imdb: 'tt31739491', tmdb: 5 })).toBe('https://www.imdb.com/title/tt31739491/');
  });
  it.each([undefined, '', 'tt123', 'nm0000001', 'tt0078748/../x', 'tt0078748?x=1', 'javascript:alert(1)', ' tt0078748', 'TT0078748', 12345678, 'tt0078748 '])(
    'gives nothing for %j, so no odd value can reach an href',
    (v) => {
      expect(imdbUrl({ imdb: v as never })).toBeUndefined();
    },
  );
  it('gives nothing without ids', () => {
    expect(imdbUrl({})).toBeUndefined();
  });
});
