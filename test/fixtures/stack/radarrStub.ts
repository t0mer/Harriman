import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/** A tiny Radarr v3 API with invented data. Nothing here comes from a real library. */
export const STUB_API_KEY = 'stub-radarr-key';

/** `hostile` swaps in titles that are Hebrew or contain markup, to prove they render as plain text. */
export type StubOptions = { movies?: number; hostile?: boolean };
export type RadarrStub = { port: number; setDown(down: boolean): void; close(): Promise<void> };

const TITLES = ['Fixture Film', 'Sample Picture', 'Demo Feature', 'Placeholder Story', 'Test Reel'];

export function makeMovies(n: number) {
  return Array.from({ length: n }, (_, i) => {
    const id = i + 1;
    const nn = String(id).padStart(2, '0');
    return {
      id,
      title: `${TITLES[i % TITLES.length]} ${nn}`,
      originalTitle: `${TITLES[i % TITLES.length]} ${nn}`,
      year: 2000 + (i % 25),
      genres: i % 2 ? ['Drama'] : ['Comedy', 'Adventure'],
      tags: [],
      tmdbId: 9000 + id,
      imdbId: `tt90000${nn}`,
      status: 'released',
      monitored: i % 3 !== 0,
      hasFile: i % 4 !== 0,
      qualityProfileId: 1,
      path: `/media/movies/fixture-${nn}`,
      added: `2024-01-${String((i % 27) + 1).padStart(2, '0')}T10:00:00Z`,
      runtime: 90 + i,
      overview: `Invented overview ${nn}.`,
      images: [
        { coverType: 'poster', remoteUrl: `https://image.tmdb.org/t/p/original/fixture-poster-${nn}.jpg` },
        { coverType: 'fanart', remoteUrl: `https://image.tmdb.org/t/p/original/fixture-fanart-${nn}.jpg` },
      ],
      ...(i % 4 !== 0 ? { movieFile: { quality: { quality: { name: 'Bluray-1080p' } }, size: 8_000_000_000 + i } } : {}),
      ratings: { tmdb: { value: 5 + (i % 5) } },
    };
  });
}

export async function startRadarrStub(opts: StubOptions = {}): Promise<RadarrStub> {
  const movies = makeMovies(opts.movies ?? 25);
  let down = false;
  const page = (records: unknown[]) => ({ page: 1, pageSize: 1000, totalRecords: records.length, records });
  const routes: Record<string, () => unknown> = {
    '/api/v3/system/status': () => ({ version: '5.0.0' }),
    '/api/v3/diskspace': () => [{ path: '/media', label: 'media', freeSpace: 400_000_000_000, totalSpace: 1_000_000_000_000 }],
    '/api/v3/health': () => [{ source: 'IndexerStatusCheck', type: 'warning', message: 'Indexer Fixture Indexer is unavailable' }],
    '/api/v3/system/task': () => [{ taskName: 'RefreshMovie', lastExecution: '2026-12-29T03:00:00Z' }],
    '/api/v3/movie': () => movies,
    '/api/v3/qualityprofile': () => [{ id: 1, name: 'HD-1080p' }],
    '/api/v3/tag': () => [],
    '/api/v3/queue': () =>
      page([{ id: 1, title: opts.hostile ? 'סרט.בדיקה.2000.1080p' : 'Fixture.Film.01.2000.1080p', status: 'downloading', protocol: 'torrent', size: 8e9, sizeleft: 4e9, timeleft: '00:10:00', movieId: 1, trackedDownloadState: 'downloading' }]),
    '/api/v3/calendar': () => [{ id: 2, title: 'Sample Picture 02', inCinemas: new Date(Date.now() + 36 * 3600_000).toISOString(), hasFile: false }],
    '/api/v3/wanted/missing': () => page([{ id: 3, title: 'Sample Picture 03', year: 2003, monitored: true, hasFile: false, inCinemas: '2026-10-01T00:00:00Z' }]),
    '/api/v3/wanted/cutoff': () => page([{ id: 4, title: 'Sample Picture 04', year: 2004, monitored: true, hasFile: true }]),
    '/api/v3/history': () => page([{ id: 1, movieId: 1, date: '2026-12-28T12:00:00Z', eventType: 'grabbed', sourceTitle: opts.hostile ? '<script>window.__pwned=1</script>' : 'Fixture.Film.01', quality: { quality: { name: 'Bluray-1080p' } } }]),
  };
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://stub');
    if (down) return void res.writeHead(503).end('down');
    if (req.headers['x-api-key'] !== STUB_API_KEY) return void res.writeHead(401).end('bad key');
    const one = /^\/api\/v3\/movie\/(\d+)$/.exec(url.pathname);
    if (one) {
      const m = movies.find((x) => String((x as { id: number }).id) === one[1]);
      return void (m ? res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(m)) : res.writeHead(404).end('not found'));
    }
    const handler = routes[url.pathname];
    if (!handler) return void res.writeHead(404).end('not found');
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(handler()));
  });
  await new Promise<void>((resolve) => server.listen(0, '0.0.0.0', resolve));
  return {
    port: (server.address() as AddressInfo).port,
    setDown: (d) => void (down = d),
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
