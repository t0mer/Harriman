# Harriman

A read-only dashboard for a self-hosted media stack, built on top of [arr-mcp](https://github.com/t0mer/arr-mcp). It talks to arr-mcp only, never to Radarr, Plex or any other service directly, and it ships as a Docker image and as a Cloudflare Worker from one codebase. Named after Walter Harriman, the Stargate Command technician who watches the console and announces what comes through the gate.

> **Status: early development (milestone M2).** Login, sessions, security headers and the arr-mcp connection are in place, and the API serves the `health` panel. The remaining panels and the dashboard pages arrive in later milestones, so after signing in you currently see only a placeholder page.

| Light | Dark |
|---|---|
| ![Login, light](assets/screenshots/login-light.png) | ![Login, dark](assets/screenshots/login-dark.png) |

## Features (so far)

- Always behind a username and password. There is no mode without login: with missing or invalid configuration Docker refuses to start and the Worker answers `503` on every `/api/*` route.
- One account, set by configuration. Sessions are random 256-bit ids stored server-side as a hash, with absolute expiry. Changing the username, password or arr-mcp token ends every session.
- Login throttling: 5 failed attempts per client address in 15 minutes, and 30 per minute overall.
- Security headers (strict CSP, `nosniff`, no referrer) on every response, and cross-site request protection on the API.
- Talks to arr-mcp only, over MCP, as a plain API (there is no LLM). It uses a read-tier token, only the eleven read tools (enforced in code as well), follows no redirects, and shows a clear message for each failure kind.
- Service text from arr-mcp is unfenced on the server and is always rendered as text in the browser.
- Light and dark themes that follow the system setting.

## Requirements

- A running [arr-mcp](https://github.com/t0mer/arr-mcp) and a **read-tier** token for it (created on arr-mcp's Access page).
- Docker, or a Cloudflare account for the Worker build.

## Installation

### Docker

Both containers must share a Docker network for `http://arr-mcp:6060` to resolve. See [`docker-compose.example.yml`](docker-compose.example.yml).

```bash
docker run -d --name harriman -p 8080:8080 \
  --read-only --cap-drop ALL --security-opt no-new-privileges:true \
  -e ARR_MCP_URL=http://arr-mcp:6060/mcp \
  -e ARR_MCP_TOKEN=... \
  -e HARRIMAN_USERNAME=admin \
  -e HARRIMAN_PASSWORD='at-least-12-characters' \
  techblog/harriman:latest
```

The image runs as a non-root user, writes nothing to disk, and exposes `GET /healthz` (returns `ok`) for health checks.

### Cloudflare Worker

The Worker build is configured in [`wrangler.jsonc`](wrangler.jsonc) with placeholders only. Set `HARRIMAN_PASSWORD` and `ARR_MCP_TOKEN` with `wrangler secret put`, serve it from a custom domain over HTTPS, and note that sessions and throttle counters live in a SQLite-backed Durable Object. A full Worker guide, including how to reach arr-mcp through a Cloudflare Tunnel, comes with a later milestone.

## Configuration

Parsed once at startup. An invalid value fails with a message naming the variable, never its value.

| Variable | Default | Description |
|---|---|---|
| `ARR_MCP_URL` | required | Full arr-mcp URL including `/mcp`. Must be `http` or `https`. |
| `ARR_MCP_TOKEN` | required, secret | Read-tier arr-mcp token. |
| `ARR_MCP_TIMEOUT_MS` | `30000` | Per arr-mcp call, 1000 to 120000. |
| `ARR_MCP_ACCESS_CLIENT_ID`, `ARR_MCP_ACCESS_CLIENT_SECRET` | none, secret | Cloudflare Access service token, when arr-mcp is behind Access. Set both or neither. Sent as `CF-Access-Client-Id` / `CF-Access-Client-Secret` on every arr-mcp request. |
| `HARRIMAN_USERNAME` | required | Dashboard username, 1 to 64 characters. |
| `HARRIMAN_PASSWORD` | required, secret | Dashboard password, at least 12 characters. No default and none is generated. |
| `SESSION_DAYS` | `30` | Session lifetime, 1 to 90 days. |
| `COOKIE_SECURE` | `false` | Docker only. Set `true` when served over HTTPS (also uses the `__Host-` cookie prefix). The Worker is always secure. |
| `ALLOWED_HOSTS` | empty | Comma-separated `Host` values (with or without port). Empty accepts any host. `/healthz` is always answered. Recommended in production. |
| `DEFAULT_THEME` | `system` | `light`, `dark` or `system`. Reported by `/api/meta`; the UI currently follows the system setting. |
| `PORT` | `8080` | Docker only. |
| `LOG_LEVEL` | `info` | Accepted and validated, not applied yet. |
| `HARRIMAN_VERSION` | `dev` | Shown after login. The image sets it from the build argument `VERSION`. |
| `<NAME>_FILE` for `ARR_MCP_TOKEN`, `HARRIMAN_PASSWORD`, `ARR_MCP_ACCESS_CLIENT_ID`, `ARR_MCP_ACCESS_CLIENT_SECRET` | none | Docker only. Read the secret from a file (Docker/Kubernetes secrets). Setting both the variable and its `_FILE` form is an error. |

## API

All routes except `/healthz` and `POST /api/login` need a session cookie and answer `401 {"error":"login_required"}` without one. Responses carry `Cache-Control: no-store`.

| Method and path | Purpose |
|---|---|
| `GET /healthz` | Liveness. Returns `ok` only. Open. |
| `POST /api/login` | JSON `{ "username", "password" }`. `204` and a session cookie, `401`, or `429` with `Retry-After`. |
| `POST /api/logout` | Deletes the server-side session. `204`. |
| `GET /api/meta` | Version, theme, the panels that can be shown and the configured service ids (taken from arr-mcp's health; empty while arr-mcp is unreachable). |
| `GET /api/panels/:id` | One panel as `{ data, fetchedAt, stale, degraded, error? }`. Only `health` exists so far. `502` with an `error` of kind `arr_mcp_unreachable`, `arr_mcp_auth`, `arr_mcp_forbidden`, `timeout`, `tool_error` or `bad_response` when arr-mcp cannot be used. Unknown ids are `404`. |

`POST` requests must be `application/json`, at most 4 KB, and carry an `Origin` whose host matches the request host.

## Troubleshooting

When a panel cannot be loaded the API answers `502` with one of these error kinds:

| Kind | Meaning and what to check |
|---|---|
| `arr_mcp_unreachable` | arr-mcp did not answer. Check `ARR_MCP_URL`, that arr-mcp is running, and (Docker) that both containers share a network. |
| `arr_mcp_auth` | `401`. Check `ARR_MCP_TOKEN`: it must be a valid **read-tier** token. |
| `arr_mcp_forbidden` | `403`. Add the host in `ARR_MCP_URL` to arr-mcp's `auth.allowed_hosts`, or check the Cloudflare Access service token and policy. A Cloudflare Access login page or redirect is reported here too. |
| `timeout` | arr-mcp did not answer in time. Raise `ARR_MCP_TIMEOUT_MS` or check arr-mcp. |
| `tool_error` | arr-mcp reported an error for the call. |
| `bad_response` | The response was not understood, or arr-mcp redirected (redirects are never followed). |

## Security notes

- **Use HTTPS for anything beyond a trusted LAN.** Over plain HTTP the password is sent unencrypted. Set `COOKIE_SECURE=true` once you serve over HTTPS.
- **Behind a reverse proxy, preserve the `Host` header** (nginx: `proxy_set_header Host $host;`). POST requests are only accepted when the browser's `Origin` host equals the request's host; a proxy that rewrites `Host` makes every login and logout fail with `403`.
- **Set `ALLOWED_HOSTS`** to your public hostname(s). Without it the app answers on any `Host`, which leaves it open to DNS-rebinding style access. `/healthz` is exempt so health checks keep working.
- **Behind a reverse proxy**, the Docker build throttles by socket address and never trusts `X-Forwarded-For`, so all clients share one counter (5 failures in 15 minutes locks everyone out of logging in; existing sessions keep working). The Worker uses `CF-Connecting-IP`.
- The global limit of 30 failed attempts a minute means anyone who can reach the login page can briefly block new logins by guessing. This is a deliberate trade-off: it caps distributed guessing at the cost of availability for new logins.
- Docker keeps sessions in memory, so a restart logs everyone out. The Worker keeps them in the Durable Object.
- The arr-mcp token, dashboard password and session ids are never logged and never sent to the browser (apart from your own session cookie).

## Development

```bash
npm ci
npm run lint && npm run typecheck
npm test                 # unit, contract and workerd tests (needs `npm run build:web` first, and Docker for the contract tests)
npm run test:e2e         # Playwright login smoke tests (needs `npx playwright install chromium`)
npm run build:web        # web app -> dist/web
npm run dev:web          # Vite dev server, proxies /api to localhost:8080
PORT=8080 ARR_MCP_URL=... ARR_MCP_TOKEN=... HARRIMAN_USERNAME=... HARRIMAN_PASSWORD=... npm run dev:node
npm run dev:worker       # wrangler dev (put the same variables in .dev.vars)
```

The contract tests start a real arr-mcp container (`ghcr.io/bardesss/arr-mcp`, pinned) against a stub Radarr with invented data. They never read `.env` and never contact a real media stack.

Layout: `src/core` is platform-neutral (no `node:*` or `cloudflare:*` imports, enforced by ESLint), `src/platform/node` and `src/platform/worker` are the two entry points, and `web/` is the React app.

## License

Apache-2.0
