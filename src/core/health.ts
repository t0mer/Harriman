import type { Hono } from 'hono';

/** Liveness only: no version, no arr-mcp call, no config. */
export function addHealthz(app: Hono): void {
  app.get('/healthz', (c) => {
    c.header('Cache-Control', 'no-store');
    return c.text('ok');
  });
  app.all('/healthz', (c) => c.text('method not allowed', 405));
}
