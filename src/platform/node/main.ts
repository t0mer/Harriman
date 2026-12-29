import { readFileSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';
import { serveStatic } from '@hono/node-server/serve-static';
import type { Handler } from 'hono';
import { createApp } from '../../core/app.ts';
import { parseConfig } from '../../core/config.ts';
import { gatewayFromConfig } from '../../core/mcp/gateway.ts';
import { resolveEnv } from './env.ts';
import { createRefresher } from '../../core/store/refresh.ts';
import { MemorySnapshotStore, MemoryLoginThrottle, MemorySessionStore } from './memoryStore.ts';

import { createLogger } from '../../core/log.ts';

// Until the configuration is read, everything at error level is written.
let log = createLogger('error', console.log);

let config;
try {
  config = parseConfig(resolveEnv(process.env, (p) => readFileSync(p, 'utf8')));
} catch (err) {
  // Fail closed: never start without a valid login configuration.
  log({ level: 'error', msg: (err as Error).message });
  process.exit(1);
}

log = createLogger(config.LOG_LEVEL, console.log);

// Static app shell. Hono's middleware chain adds the security headers; unknown paths fall back to the SPA.
const files = serveStatic({ root: './public' });
const index = serveStatic({ root: './public', path: 'index.html' });
const noop = async () => {};
const staticHandler: Handler = async (c, next) => (await files(c, noop)) ?? index(c, next);

const version = process.env['HARRIMAN_VERSION'] ?? 'dev';
const gateway = gatewayFromConfig(config, version);
const app = createApp({
  config,
  gateway,
  refresher: createRefresher({ store: new MemorySnapshotStore(), now: Date.now, log }),
  sessions: new MemorySessionStore(),
  throttle: new MemoryLoginThrottle(),
  // Socket address only. X-Forwarded-For is client-controlled and is never trusted.
  clientAddress: (c) => getConnInfo(c).remote.address ?? 'unknown',
  secureCookie: config.COOKIE_SECURE,
  version,
  log,
  staticHandler,
});

const server = serve({ fetch: app.fetch, port: config.PORT });
log({ level: 'info', msg: 'listening', port: config.PORT });

const shutdown = () => {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 4000).unref();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
