import type { Hono } from 'hono';
import { createApp } from '../../core/app.ts';
import { parseConfig } from '../../core/config.ts';
import { createFailClosedApp } from '../../core/failClosed.ts';
import type { LoginThrottle, SessionRecord, SessionStore } from '../../core/store/types.ts';
import { StackObject } from './stackObject.ts';

export { StackObject };

interface Env {
  STACK: DurableObjectNamespace<StackObject>;
  [key: string]: unknown;
}

import { createLogger } from '../../core/log.ts';

const errorLog = createLogger('error', console.log);

// Built lazily on the first request: no work at module scope.
let app: Hono | undefined;

function build(env: Env): Hono {
  const vars: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(env)) if (typeof v === 'string') vars[k] = v;
  let config;
  try {
    config = parseConfig(vars);
  } catch (err) {
    errorLog({ level: 'error', msg: (err as Error).message });
    return createFailClosedApp();
  }
  const log = createLogger(config.LOG_LEVEL, console.log);
  // One Durable Object instance, addressed by a fixed name. Wrapped so `this` is never lost.
  const stub = () => env.STACK.getByName('stack');
  const sessions: SessionStore = {
    put: (r: SessionRecord) => stub().sessionPut(r),
    get: (hash) => stub().sessionGet(hash),
    delete: (hash) => stub().sessionDelete(hash),
  };
  const throttle: LoginThrottle = {
    attempt: (key, now) => stub().attempt(key, now),
    release: (key, now) => stub().release(key, now),
  };
  const version = typeof env['HARRIMAN_VERSION'] === 'string' ? env['HARRIMAN_VERSION'] : 'dev';
  return createApp({
    config,
    data: { fetch: (r) => stub().fetch(r) },
    sessions,
    throttle,
    clientAddress: (c) => c.req.header('cf-connecting-ip') ?? 'unknown',
    secureCookie: true, // always Secure on the Worker
    version,
    log,
  });
}

export default {
  fetch(request: Request, env: Env): Response | Promise<Response> {
    app ??= build(env);
    return app.fetch(request);
  },
} satisfies ExportedHandler<Env>;
