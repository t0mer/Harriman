import { Hono, type Context, type Handler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { createAccessVerifier, type AccessVerifier } from './auth/access.ts';
import { credentialTag, verifyCredentials, type Credentials } from './auth/credentials.ts';
import { cookieName, createSessionService } from './auth/session.ts';
import type { Config } from './config.ts';
import { throttleKey } from './auth/throttle.ts';
import { addHealthz } from './health.ts';
import type { Gateway } from './mcp/gateway.ts';
import { createDataApp, type DataBackend } from './data.ts';
import type { Refresher } from './panels/index.ts';
import { SECURITY_HEADERS } from './security.ts';
import type { LoginThrottle, SessionStore } from './store/types.ts';

export type Deps = {
  config: Config;
  /** arr-mcp, the only upstream Harriman talks to. */
  /** Answers the data routes. Give this, or `gateway` and `refresher` to build one in-process. */
  /** Cloudflare Access verifier. Built from ACCESS_TEAM_DOMAIN and ACCESS_AUD when not given. */
  access?: AccessVerifier;
  data?: DataBackend;
  gateway?: Gateway;
  /** Cache and refresh rules; arr-mcp is only called through it. */
  refresher?: Refresher;
  sessions: SessionStore;
  throttle: LoginThrottle;
  /** Client address for throttling: socket address on Node, CF-Connecting-IP on the Worker. */
  clientAddress: (c: Context) => string;
  /** Send the session cookie with `Secure` and the `__Host-` prefix. */
  secureCookie: boolean;
  version: string;
  clock?: () => number;
  log?: (event: Record<string, unknown>) => void;
  /** Serves the static app shell (Node only; the Worker uses Workers Static Assets). */
  staticHandler?: Handler;
};

const MAX_LOGIN_BODY = 4096;
const POST_ROUTES = new Set(['/api/login', '/api/logout']);

function localData(deps: Deps): DataBackend {
  if (!deps.gateway || !deps.refresher) throw new Error('createApp needs `data`, or `gateway` and `refresher`');
  return createDataApp({ config: deps.config, gateway: deps.gateway, refresher: deps.refresher, version: deps.version, log: deps.log ?? (() => {}), now: deps.clock ?? Date.now });
}

export function createApp(deps: Deps): Hono {
  const { config } = deps;
  const now = deps.clock ?? Date.now;
  const log = deps.log ?? (() => {});
  const cookie = cookieName(deps.secureCookie);

  const creds: Credentials = {
    username: config.HARRIMAN_USERNAME,
    password: config.HARRIMAN_PASSWORD,
    tokenKey: config.ARR_MCP_TOKEN,
  };
  let sessionsPromise: Promise<ReturnType<typeof createSessionService>> | undefined;
  const sessions = () =>
    (sessionsPromise ??= credentialTag(creds).then((tag) => createSessionService(deps.sessions, tag, config.SESSION_DAYS)));

  const app = new Hono();

  // 1. Security headers on every response, including refusals.
  app.use('*', async (c, next) => {
    await next();
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) c.res.headers.set(k, v);
  });

  // 2. Host allow-list. /healthz is exempt: it reveals nothing and the container healthcheck
  // calls it with Host 127.0.0.1.
  app.use('*', async (c, next) => {
    if (config.ALLOWED_HOSTS.length > 0 && c.req.path !== '/healthz') {
      const host = new URL(c.req.url).host.toLowerCase();
      const name = host.replace(/:\d+$/, '');
      if (!config.ALLOWED_HOSTS.includes(host) && !config.ALLOWED_HOSTS.includes(name)) {
        return c.text('forbidden host', 403);
      }
    }
    await next();
  });

  addHealthz(app);

  // 3a. Optional Cloudflare Access layer: every /api request, login included, must carry a valid
  // assertion. It never replaces the login; it sits in front of it.
  const access =
    deps.access ??
    (config.ACCESS_TEAM_DOMAIN && config.ACCESS_AUD ? createAccessVerifier({ teamDomain: config.ACCESS_TEAM_DOMAIN, aud: config.ACCESS_AUD }) : undefined);
  if (access) {
    app.use('/api/*', async (c, next) => {
      if (!(await access.verify(c.req.header('cf-access-jwt-assertion')))) {
        c.header('Cache-Control', 'no-store');
        log({ level: 'warn', event: 'access_denied' });
        return c.json({ error: 'access_required' }, 403);
      }
      await next();
    });
  }

  // 3. Request guards for the API.
  app.use('/api/*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    const method = c.req.method;
    const isPost = method === 'POST' && POST_ROUTES.has(c.req.path);
    if (method !== 'GET' && !isPost) return c.json({ error: 'method_not_allowed' }, 405);
    if (c.req.header('sec-fetch-site') === 'cross-site') return c.json({ error: 'forbidden' }, 403);
    if (isPost) {
      let originHost = '';
      try {
        originHost = new URL(c.req.header('origin') ?? '').host;
      } catch {
        /* missing or malformed Origin stays empty and is refused below */
      }
      if (!originHost || originHost !== new URL(c.req.url).host) return c.json({ error: 'forbidden' }, 403);
      if (!(c.req.header('content-type') ?? '').toLowerCase().startsWith('application/json')) {
        return c.json({ error: 'unsupported_media_type' }, 415);
      }
    }
    await next();
  });

  // Cap request bodies while they are read (Content-Length and streamed bytes), before any buffering.
  app.use(
    '/api/*',
    bodyLimit({ maxSize: MAX_LOGIN_BODY, onError: (c) => c.json({ error: 'payload_too_large' }, 413) }),
  );

  // 4. Authentication: deny by default. Only POST /api/login is exempt.
  app.use('/api/*', async (c, next) => {
    if (c.req.method === 'POST' && c.req.path === '/api/login') return next();
    const svc = await sessions();
    if (!(await svc.validate(getCookie(c, cookie), now()))) return c.json({ error: 'login_required' }, 401);
    await next();
  });

  app.post('/api/login', async (c) => {
    const ip = deps.clientAddress(c);
    const key = throttleKey(ip);
    const at = now();
    // Atomic: counts this attempt before the (async) password check, so bursts cannot slip through.
    const verdict = await deps.throttle.attempt(key, at);
    if (!verdict.allowed) {
      c.header('Retry-After', String(verdict.retryAfter));
      return c.json({ error: 'too_many_attempts' }, 429);
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      body = undefined;
    }
    const { username, password } = (body ?? {}) as { username?: unknown; password?: unknown };
    // Malformed requests keep their throttle slot, so junk cannot be sent for free.
    if (typeof username !== 'string' || typeof password !== 'string') return c.json({ error: 'bad_request' }, 400);

    if (!(await verifyCredentials(creds, username, password))) {
      // Never log the submitted username or password.
      log({ level: 'warn', event: 'login_failed', ip, at: new Date(now()).toISOString() });
      return c.json({ error: 'invalid_credentials' }, 401);
    }
    await deps.throttle.release(key, at);
    const { id, maxAgeSeconds } = await (await sessions()).create(now());
    setCookie(c, cookie, id, {
      httpOnly: true,
      sameSite: 'Lax',
      path: '/',
      maxAge: maxAgeSeconds,
      secure: deps.secureCookie,
    });
    return c.body(null, 204);
  });

  app.post('/api/logout', async (c) => {
    await (await sessions()).destroy(getCookie(c, cookie));
    deleteCookie(c, cookie, { path: '/', secure: deps.secureCookie });
    return c.body(null, 204);
  });

  // Data routes run after authentication. On the Worker they are answered by the one Durable
  // Object that owns the cache, the single-flight map and the arr-mcp client.
  const data = deps.data ?? localData(deps);
  const forward = async (c: Context) => {
    const res = await data.fetch(c.req.raw);
    return new Response(res.body, res); // a mutable copy, so the headers set above can be added
  };
  app.get('/api/meta', forward);
  app.get('/api/panels/:id', forward);
  app.get('/api/library', forward);
  app.get('/api/poster', forward);
  app.get('/api/title', forward);
  app.get('/api/search', forward);
  app.get('/api/details/:service/:id', forward);

  app.all('/api/*', (c) => c.json({ error: 'not_found' }, 404));

  if (deps.staticHandler) app.get('*', deps.staticHandler);
  return app;
}
