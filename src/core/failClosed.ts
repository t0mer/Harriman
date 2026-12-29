import { Hono } from 'hono';
import { addHealthz } from './health.ts';
import { SECURITY_HEADERS } from './security.ts';

/**
 * Served when configuration is missing or invalid. Liveness still answers, but every
 * API route returns 503: there is never a mode without a login.
 */
export function createFailClosedApp(): Hono {
  const app = new Hono();
  app.use('*', async (c, next) => {
    await next();
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) c.res.headers.set(k, v);
  });
  addHealthz(app);
  app.all('/api/*', (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json({ error: 'not_configured', message: 'Server configuration is invalid. Check the logs.' }, 503);
  });
  return app;
}
