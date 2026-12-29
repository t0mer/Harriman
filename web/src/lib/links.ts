const IMDB_ID = /^tt[0-9]{5,10}$/;

/** The IMDb page of a title, only for a well-formed title id: nothing else can end up in an href. */
export function imdbUrl(ids: Record<string, string | number | undefined>): string | undefined {
  const id = ids['imdb'];
  return typeof id === 'string' && IMDB_ID.test(id) ? `https://www.imdb.com/title/${id}/` : undefined;
}
