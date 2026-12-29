import { serve } from '@hono/node-server';
import { createApp } from '../../core/app.ts';
import { parseConfig } from '../../core/config.ts';

let config;
try {
  config = parseConfig(process.env);
} catch (err) {
  console.error(JSON.stringify({ level: 'error', msg: (err as Error).message }));
  process.exit(1);
}

const server = serve({ fetch: createApp({ config }).fetch, port: config.PORT });
console.log(JSON.stringify({ level: 'info', msg: 'listening', port: config.PORT }));

const shutdown = () => {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 4000).unref();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
