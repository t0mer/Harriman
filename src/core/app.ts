import { Hono } from 'hono';
import type { Config } from './config.ts';

export type Deps = { config: Config };

export function createApp(_deps: Deps): Hono {
  const app = new Hono();
  app.get('/healthz', (c) => {
    c.header('Cache-Control', 'no-store');
    return c.text('ok');
  });
  app.all('/healthz', (c) => c.text('method not allowed', 405));
  return app;
}
