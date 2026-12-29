import { Hono } from 'hono';
import type { Config } from './config.ts';
import type { Gateway } from './mcp/gateway.ts';
import { DETAILS_TTL_MS, mapDetails, parseDetailsTarget } from './panels/details.ts';
import { healthPanel } from './panels/health.ts';
import { PANELS, configuredServices, isPanelId, serveKeyed, servePanel, toolFetcher, visiblePanels, type Refresher } from './panels/index.ts';
import { SEARCH_TTL_MS, mapSearch, parseSearchQuery } from './panels/search.ts';
import { TITLE_TTL_MS, mapTitleDetails, parseTitleQuery } from './panels/titleDetails.ts';
import { POSTER_TTL_MS, mapPoster, parsePosterQuery } from './panels/poster.ts';
import { LIBRARY_TTL_MS, libraryKey, mapLibrary, parseLibraryQuery } from './panels/library.ts';
import type { Meta } from '../shared/types.ts';

export type DataBackend = { fetch(request: Request): Response | Promise<Response> };

export type DataDeps = {
  config: Pick<Config, 'DEFAULT_THEME'>;
  gateway: Gateway;
  refresher: Refresher;
  version: string;
  log: (event: Record<string, unknown>) => void;
  now: () => number;
};

/**
 * The authenticated data routes. It trusts its caller: authentication happens in front of it
 * (in the main app), so it must never be reachable directly from the network.
 */
export function createDataApp(d: DataDeps): Hono {
  const app = new Hono();
  app.use('*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
  });

  app.get('/api/meta', async (c) => {
    // Configured services come from the health panel; if arr-mcp is down, none are known yet.
    const h = await servePanel(healthPanel, d.refresher, d.gateway, d.log, d.now);
    const services = h.body.data ? configuredServices(h.body.data) : [];
    const meta: Meta = { version: d.version, theme: d.config.DEFAULT_THEME, panels: visiblePanels(services), services };
    return c.json(meta);
  });

  app.get('/api/panels/:id', async (c) => {
    const id = c.req.param('id');
    if (!isPanelId(id)) return c.json({ error: 'not_found' }, 404);
    const r = await servePanel(PANELS[id], d.refresher, d.gateway, d.log, d.now);
    return c.json(r.body, r.status);
  });

  app.get('/api/library', async (c) => {
    const q = parseLibraryQuery(new URL(c.req.url).searchParams);
    if (!q.ok) return c.json({ error: 'bad_request', message: q.error }, 400);
    const f = toolFetcher(d.gateway, 'get_library', { ...q.args }, mapLibrary, d.log, 'library');
    const r = await serveKeyed(d.refresher, libraryKey(q.args), LIBRARY_TTL_MS, f);
    return c.json(r.body, r.status);
  });

  app.get('/api/details/:service/:id', async (c) => {
    const t = parseDetailsTarget(c.req.param('service'), c.req.param('id'));
    if (!t.ok) return c.json({ error: 'bad_request', message: t.error }, 400);
    const f = toolFetcher(d.gateway, 'get_media_details', { ...t.args }, (x, cards) => mapDetails(x, cards), d.log, 'details');
    const r = await serveKeyed(d.refresher, t.key, DETAILS_TTL_MS, f);
    return c.json(r.body, r.status);
  });

  // A text search over the whole library (the *arrs and the media server), for a title by name.
  app.get('/api/search', async (c) => {
    const q = parseSearchQuery(new URL(c.req.url).searchParams);
    if (!q.ok) return c.json({ error: 'bad_request', message: q.error }, 400);
    const f = toolFetcher(d.gateway, 'search_media', { ...q.args }, mapSearch, d.log, 'search');
    const r = await serveKeyed(d.refresher, q.key, SEARCH_TTL_MS, f);
    return c.json(r.body, r.status);
  });

  // A title found by name, for titles only the media server holds (no *arr id to ask by).
  app.get('/api/title', async (c) => {
    const q = parseTitleQuery(new URL(c.req.url).searchParams);
    if (!q.ok) return c.json({ error: 'bad_request', message: q.error }, 400);
    const f = toolFetcher(d.gateway, 'get_media_details', { ...q.args }, (x, cards) => mapTitleDetails(x, cards, q.want), d.log, 'title');
    const r = await serveKeyed(d.refresher, q.key, TITLE_TTL_MS, f);
    return c.json(r.body, r.status);
  });

  // A poster for a title that arr-mcp's library cards carry none for (a media-server-only title),
  // found through arr-mcp's own lookup. Matched by id; cached for a day.
  app.get('/api/poster', async (c) => {
    const q = parsePosterQuery(new URL(c.req.url).searchParams);
    if (!q.ok) return c.json({ error: 'bad_request', message: q.error }, 400);
    const f = toolFetcher(d.gateway, 'search_media', { ...q.args }, (_x, cards) => mapPoster(cards, q.want), d.log, 'poster');
    const r = await serveKeyed(d.refresher, q.key, POSTER_TTL_MS, f);
    return c.json(r.body, r.status);
  });

  app.all('*', (c) => c.json({ error: 'not_found' }, 404));
  return app;
}
