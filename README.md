# Harriman

A read-only dashboard for a self-hosted media stack, built on top of [arr-mcp](https://github.com/bardesss/arr-mcp). One web page shows the library, downloads, calendar, playback, requests, gaps and service health. Harriman talks to arr-mcp only, over MCP, and never to Radarr, Plex or any other service directly. There is no LLM in it. It ships as a Docker image and as a Cloudflare Worker from one codebase, and it is always behind a username and password. Named after Walter Harriman, the Stargate Command technician who watches the console and announces what comes through the gate.

| Overview (dark) | Library (light) |
|---|---|
| ![Overview in dark mode: downloads, disk space, charts, recent activity and a status strip at the bottom](assets/screenshots/overview-dark.png) | ![Library as a poster grid with filters and paging](assets/screenshots/library-light.png) |

| Library search (light) | Details card (dark) |
|---|---|
| ![Searching the library by title](assets/screenshots/library-search-light.png) | ![The details card of a title](assets/screenshots/details-dark.png) |

All screenshots use invented fixture data and generated placeholder posters.

## Contents

- [Features](#features)
- [How it works](#how-it-works)
- [Requirements](#requirements)
- [Installation](#installation)
- [Configuration](#configuration)
- [Usage](#usage)
- [API reference](#api-reference)
- [Panels and caching](#panels-and-caching)
- [Troubleshooting](#troubleshooting)
- [Security notes](#security-notes)
- [Development](#development)
- [Contributing](#contributing)
- [License](#license)

## Features

- **Overview, Library, Calendar, Gaps and System pages.** A status strip says all is well, or names what is wrong, with each failing service's detail and remedy. On the Overview it sits at the bottom, under the charts. The charts are plain SVG built from the current snapshot only, because Harriman keeps no history, so there are no trends over time.
- **Panels fail on their own.** Each panel loads, errors and refreshes separately and shows one of five states: loading, data, empty, degraded and error with older data ("as of 12:04"). An empty list from a service that did not answer is reported as an outage, not as "nothing here".
- **Only what exists.** Panels are shown only when the stack has a service that can feed them: no "Now playing" without a media server, no "Requests" without Seerr.
- **Library with posters.** 20 titles per page, filters and paging in the URL, and a details panel that is a shareable link. Posters load straight from TMDB and TheTVDB, and only from those two hosts.
- **Survives outages.** The last good snapshot of every panel is kept. If arr-mcp goes down, the dashboard shows the old data with its age.
- **Gentle on your stack.** Nothing is fetched unless a browser asks. A closed dashboard puts no load on arr-mcp, and every open tab shares one cache.
- **Secure by default.** Always behind a login, strict CSP, no inline scripts or styles, read-tier token plus an in-code allowlist of the eleven read tools, no redirects followed, and an optional Cloudflare Access layer.
- **Accessible and readable.** Light and dark themes, keyboard navigation with a skip link, `prefers-reduced-motion`, right-to-left titles (`dir="auto"`), and a kiosk mode (`?kiosk=1`) for a wall display. An automated axe-core run on every page in both themes found no violations.
- **Small.** About 125 KB of JavaScript, gzipped.

## How it works

```mermaid
flowchart LR
  B[Browser] -->|session cookie| H[Harriman]
  H -->|"MCP, read-tier token"| A[arr-mcp]
  A --> S[Radarr, Sonarr, Plex, ...]
  B -.->|posters| T[TMDB / TheTVDB]
```

```
Docker:  Browser -> Hono on Node ----------------------> arr-mcp /mcp -> services
Worker:  Browser -> (optional Access) -> Worker -> Durable Object -> Access -> Tunnel -> arr-mcp /mcp -> services
```

The backend exists for three reasons: it keeps the arr-mcp token out of the browser, arr-mcp sends no CORS headers on `/mcp`, and one cache protects the real services from every open tab.

## Requirements

- A running [arr-mcp](https://github.com/bardesss/arr-mcp) and a **read-tier** token for it, created on arr-mcp's Access page. If arr-mcp sets `auth.allowed_hosts`, the host in `ARR_MCP_URL` must be listed there.
- Docker, or a Cloudflare account for the Worker build.
- Tested against arr-mcp 2.12.0.

## Installation

### Docker

The image is published to Docker Hub as `techblog/harriman` by the [Release workflow](.github/workflows/release.yml), for `linux/amd64` and `linux/arm64`. Until the first release is published, build it yourself with `docker build -t techblog/harriman .`.

Both containers need a shared Docker network for `http://arr-mcp:6060` to resolve. See [`docker-compose.example.yml`](docker-compose.example.yml).

```bash
docker run -d --name harriman -p 8080:8080 \
  --read-only --cap-drop ALL --security-opt no-new-privileges:true \
  -e ARR_MCP_URL=http://arr-mcp:6060/mcp \
  -e ARR_MCP_TOKEN=... \
  -e HARRIMAN_USERNAME=admin \
  -e HARRIMAN_PASSWORD='at-least-12-characters' \
  techblog/harriman:latest
```

The image runs as a non-root user (distroless, pinned by digest), writes nothing to disk, stops within a second on `SIGTERM`, and exposes `GET /healthz` (returns `ok`, does not call arr-mcp). Open `http://localhost:8080` and sign in.

### Cloudflare Worker

The Worker is configured in [`wrangler.jsonc`](wrangler.jsonc) with placeholders only. It serves the web app from Workers Static Assets, and keeps sessions, login counters, the snapshot cache and the arr-mcp client in one SQLite-backed Durable Object.

1. Reach arr-mcp from Cloudflare. A Worker cannot see your home network, so use a [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/):
   1. Add a public hostname to your existing tunnel that forwards **only `/mcp`** to `http://arr-mcp:6060`. Every other path, arr-mcp's configuration UI above all, must return 404.
   2. Protect that hostname with an Access application whose only policy is **Service Auth** for one service token made for Harriman.
   3. Keep the service token's id and secret for step 4. If arr-mcp pins `allowed_hosts`, add the tunnel hostname to it.
2. Build the web app and set the route in `wrangler.jsonc` to your own domain (`workers_dev` and `preview_urls` stay off):
   ```bash
   npm ci && npm run build:web
   ```
3. Add the non-secret settings under `vars` in `wrangler.jsonc`: `ARR_MCP_URL` (the tunnel hostname, ending in `/mcp`), `HARRIMAN_USERNAME`, and ideally `ALLOWED_HOSTS` (your hostname).
4. Set the secrets:
   ```bash
   npx wrangler secret put ARR_MCP_TOKEN
   npx wrangler secret put HARRIMAN_PASSWORD
   npx wrangler secret put ARR_MCP_ACCESS_CLIENT_ID
   npx wrangler secret put ARR_MCP_ACCESS_CLIENT_SECRET
   ```
5. Deploy, and serve the Worker over HTTPS on a custom domain: `npx wrangler deploy`.
6. Recommended: put a second Access application, with your normal identity provider, in front of Harriman itself, and set `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` (see [Configuration](#configuration)). The username and password still apply.

#### Deploy from GitHub Actions

Instead of steps 3 to 5 by hand, the **Deploy Worker** workflow ([`deploy-worker.yml`](.github/workflows/deploy-worker.yml)) deploys to your own Cloudflare account and configures the Worker from your repository secrets. Every setting that exists as a secret is uploaded to the Worker as a Worker secret in the same run, so nothing is set in the dashboard.

In your fork or copy of the repository, add under **Settings, Secrets and variables, Actions**:

| Name | Kind | Required | Purpose |
|---|---|---|---|
| `CLOUDFLARE_API_TOKEN` | secret | yes | A Cloudflare API token that may edit Workers and the zone of your domain. Used only to deploy, never uploaded to the Worker. |
| `CLOUDFLARE_ACCOUNT_ID` | secret | yes | Your Cloudflare account id. |
| `HARRIMAN_DOMAIN` | variable or secret | yes | The hostname to serve Harriman on, such as `harriman.example.com`. It is written into the Worker's custom-domain route. |
| `ARR_MCP_URL` | secret | yes | Full arr-mcp URL including `/mcp` (the Tunnel hostname from step 1). |
| `ARR_MCP_TOKEN` | secret | yes | The read-tier arr-mcp token. |
| `HARRIMAN_USERNAME` | secret | yes | The dashboard login. |
| `HARRIMAN_PASSWORD` | secret | yes | The dashboard password, at least 12 characters. |
| `ARR_MCP_ACCESS_CLIENT_ID`, `ARR_MCP_ACCESS_CLIENT_SECRET` | secrets | no | The Access service token, when arr-mcp is behind Access. Set both or neither. |
| `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD` | secrets | no | The optional second Access layer in front of Harriman. Set both or neither. |

Then run **Actions, Deploy Worker, Run workflow** on `main`. The run fails early and names any missing or invalid variable (never its value), builds the web app, and deploys with `wrangler deploy --secrets-file`. Secrets that are absent are left as they are on the Worker, and secrets are never deleted by a deploy. The workflow only runs on `main`, and only when you start it.

The Worker still depends on your home connection. When arr-mcp is unreachable, the dashboard shows the last snapshot and its age.

## Configuration

All configuration is by environment variable (Docker) or Worker var or secret. There are no command-line flags and no config file. It is parsed once at startup, and an invalid value fails with a message that names the variable and never its value.

| Variable | Default | Description |
|---|---|---|
| `ARR_MCP_URL` | required | Full arr-mcp URL including `/mcp`. Must be `http` or `https`. |
| `ARR_MCP_TOKEN` | required, secret | Read-tier arr-mcp token. |
| `ARR_MCP_TIMEOUT_MS` | `30000` | Per arr-mcp call, 1000 to 120000. |
| `ARR_MCP_ACCESS_CLIENT_ID`, `ARR_MCP_ACCESS_CLIENT_SECRET` | none, secret | Cloudflare Access service token, when arr-mcp is behind Access. Set both or neither. Sent as `CF-Access-Client-Id` and `CF-Access-Client-Secret` on every arr-mcp request. |
| `HARRIMAN_USERNAME` | required | Dashboard username, 1 to 64 characters. |
| `HARRIMAN_PASSWORD` | required, secret | Dashboard password, at least 12 characters. No default, and none is generated. |
| `SESSION_DAYS` | `30` | Session lifetime, 1 to 90 days. |
| `COOKIE_SECURE` | `false` | Docker only. Set `true` when served over HTTPS (this also uses the `__Host-` cookie prefix). The Worker is always secure. |
| `ACCESS_TEAM_DOMAIN` | none | Optional extra layer: `https://<team>.cloudflareaccess.com`. Nothing else is accepted, because the signing keys are fetched from it. |
| `ACCESS_AUD` | none | The Access application's AUD tag. Set both Access values or neither. |
| `ALLOWED_HOSTS` | empty | Comma-separated `Host` values (with or without port). Empty accepts any host. `/healthz` is always answered. Recommended in production. |
| `DEFAULT_THEME` | `system` | `light`, `dark` or `system`. Used until a visitor picks a theme in the header. |
| `PORT` | `8080` | Docker only. |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error`. Logs are JSON, one line per event. |
| `HARRIMAN_VERSION` | `dev` | Shown in the page footer after login. The image sets it from the build argument `VERSION`. |
| `<NAME>_FILE` for `ARR_MCP_TOKEN`, `HARRIMAN_PASSWORD`, `ARR_MCP_ACCESS_CLIENT_ID`, `ARR_MCP_ACCESS_CLIENT_SECRET` | none | Docker only. Read the secret from a file (Docker or Kubernetes secrets). Setting both the variable and its `_FILE` form is an error. |

## Usage

Sign in, then:

| Page | Shows |
|---|---|
| **Overview** (`/`) | Now playing, downloads, what is coming up, recent activity and requests, then three charts (disk space per mount, the download queue by state with overall progress, and releases per day for the next two weeks), and last the status strip with any health warnings. |
| **Library** (`/library`) | Poster grid, 20 per page. Filters: kind, monitored, has file, watched, genre, year, minimum rating and sort. Filters, page and the open title are all in the URL, so any view is a shareable link. The last filters you applied are remembered in the browser and put back when you return; **Clear** forgets them. A search box finds a title by name across the arrs and the media server (arr-mcp's `search_media`, up to 40 results, no paging); it replaces the filters while a search is shown. Titles only the media server holds open from what arr-mcp reports about them, and the details card links to IMDb where the title has an IMDb id. |
| **Calendar** (`/calendar`) | An agenda grouped by day. A date without a time stays on that calendar day. |
| **Gaps** (`/gaps`) | Missing titles, titles below their quality cutoff, and missing subtitles. |
| **System** (`/system`) | The services, with their state, latency, version and any error detail. Disk space is a chart on the Overview, and health warnings are in its status strip. |

- **Kiosk mode:** add `?kiosk=1` to hide navigation and enlarge the text, for a wall display. There is no log-out button in kiosk mode.
- **Time zone:** dates are shown in the browser's time zone. Sizes and ETAs are formatted in the browser.
- **Playback** is for one media-server user, the default one in arr-mcp. The panel names that user.

## API reference

The web app is the only intended client, but the API is plain JSON. All routes except `/healthz` and `POST /api/login` need a session cookie and answer `401 {"error":"login_required"}` without one, before doing any other work. Responses carry `Cache-Control: no-store`. Other methods get `405`.

| Method and path | Purpose |
|---|---|
| `GET /healthz` | Liveness. Returns `ok` only. Open. |
| `POST /api/login` | JSON `{ "username", "password" }`. `204` and a session cookie, `401`, or `429` with `Retry-After`. |
| `POST /api/logout` | Deletes the server-side session. `204`. |
| `GET /api/meta` | `{ version, theme, panels, services }`: the panels that can be shown and the configured service ids (taken from arr-mcp's health; empty while arr-mcp has never answered). |
| `GET /api/panels/:id` | One panel. See below. Unknown ids are `404`. |
| `GET /api/library` | One library page, `?kind=&monitored=&has_file=&watched=&genre=&year=&min_rating=&sort=&offset=`. Anything unknown, repeated or out of range is `400`. The page size is fixed at 20. |
| `GET /api/search` | `?q=&kind=` finds titles by name: `q` is 1 to 100 characters, `kind` is `movie` or `series`. Anything else is `400`. Answers are cached for 4 minutes. |
| `GET /api/poster`, `GET /api/title` | Look a poster up, or open a title the media server holds, by `kind`, `title`, `year` and a TMDB or TVDB id. |
| `GET /api/details/:service/:id` | One title. `service` is URL-encoded and may be an instance id (`radarr%2Fhd`). |

Panel and library responses share one shape:

```ts
type PanelResponse<T> = {
  data: T | null;
  fetchedAt: string | null;   // ISO 8601
  stale: boolean;
  degraded: string[];         // instances that did not answer
  error?: { kind: ErrorKind; message: string };
};
```

A panel that has a snapshot answers `200` even if the latest refresh failed (with `error` set). With no snapshot and an error it answers `502`. Sizes are in bytes and ETAs in seconds.

`POST` requests must be `application/json`, at most 4 KB, and carry an `Origin` whose host matches the request host. When the Access layer is on, every `/api/*` request, login included, also needs a valid `Cf-Access-Jwt-Assertion` and otherwise gets `403 {"error":"access_required"}`.

## Panels and caching

| Panel | arr-mcp tool | Cached for | Shown when the stack has |
|---|---|---|---|
| `health` | `get_stack_health` | 60 s | always |
| `queue` | `get_queue` | 10 s | always |
| `playing` | `get_playback` (`active`) | 15 s | jellyfin, emby or plex |
| `next-up` | `get_playback` (`next_up`) | 5 min | jellyfin, emby or plex |
| `calendar` | `get_calendar` | 15 min | radarr, sonarr, whisparr or lidarr |
| `requests` | `get_requests` | 2 min | seerr |
| `history` | `get_history` | 2 min | always |
| `missing`, `upgradable` | `get_wanted` | 30 min | radarr, sonarr or lidarr |
| `indexers` | `get_indexers` | 5 min | prowlarr |
| `subtitles` | `get_subtitles` | 30 min | bazarr |
| library, details | `get_library`, `get_media_details` | 15 min per query or title | always |

Refresh rules, the same on both platforms:

1. **On demand only.** No timers or cron. Nothing is fetched unless a browser asks.
2. A **fresh** snapshot is returned as is. A **stale** one is returned at once with `stale: true` and refreshed in the background. If it is older than ten times its lifetime, the request waits for the refresh.
3. Concurrent requests for one key share **one** arr-mcp call, and at most 4 calls run at once. A call that has not answered after a minute is abandoned.
4. **A failure never replaces good data.** The last snapshot is returned with its age and the error. Failures back off from 5 s, doubling up to 5 min.
5. Library and details entries are an LRU of 200. On Docker the cache is in memory (a restart starts cold); on the Worker it is stored in the Durable Object's SQLite, so an eviction does not lose it.

The browser polls each panel at its cache lifetime, stops when the tab is hidden, and refetches on focus.

## Troubleshooting

When a panel cannot be loaded the API answers `502` with one of these error kinds, and the page shows the message:

| Kind | Meaning and what to check |
|---|---|
| `arr_mcp_unreachable` | arr-mcp did not answer. Check `ARR_MCP_URL`, that arr-mcp is running, and (Docker) that both containers share a network. |
| `arr_mcp_auth` | `401`. Check `ARR_MCP_TOKEN`: it must be a valid **read-tier** token. |
| `arr_mcp_forbidden` | `403`. Add the host in `ARR_MCP_URL` to arr-mcp's `auth.allowed_hosts`, or check the Cloudflare Access service token and policy. A Cloudflare Access login page or a redirect to `cloudflareaccess.com` is reported here too. |
| `timeout` | arr-mcp did not answer in time. Raise `ARR_MCP_TIMEOUT_MS` or check arr-mcp. |
| `tool_error` | arr-mcp reported an error for the call. Check arr-mcp's logs; its message is deliberately not shown here. |
| `bad_response` | The response was not understood, or arr-mcp redirected (redirects are never followed). |

Other things you may see:

- **Posters are missing.** Poster data only arrives when the client declares UI support, which Harriman does. Artists and books have no posters and get a plain tile.
- **Everything says "No answer from ...".** That instance did not answer arr-mcp. The status strip on the Overview shows its error and remedy, and the System page lists it as down.
- **Every login fails with `403`.** Your reverse proxy is rewriting `Host`. Preserve it (see Security notes).
- **Login says "Too many attempts".** See the throttling note below. Wait for the time shown.
- **The Worker answers `503` on every `/api/*` route.** Its configuration is invalid. Check its logs for the name of the variable.

## Security notes

- **Use HTTPS for anything beyond a trusted LAN.** Over plain HTTP the password is sent unencrypted. Set `COOKIE_SECURE=true` once you serve over HTTPS.
- **Behind a reverse proxy, preserve the `Host` header** (nginx: `proxy_set_header Host $host;`). POST requests are only accepted when the browser's `Origin` host equals the request's host; a proxy that rewrites `Host` makes every login and logout fail with `403`.
- **Set `ALLOWED_HOSTS`** to your public hostname(s). Without it the app answers on any `Host`, which leaves it open to DNS-rebinding style access. `/healthz` is exempt so health checks keep working.
- **Login throttling:** 5 failed attempts per client address in 15 minutes, and 30 per minute overall. Behind a reverse proxy the Docker build throttles by socket address and never trusts `X-Forwarded-For`, so all clients share one counter. The Worker uses `CF-Connecting-IP`. Existing sessions keep working during a lockout. The overall limit means anyone who can reach the login page can briefly block new logins by guessing; this is a deliberate trade-off.
- **Sessions** are random 256-bit ids stored server-side as a hash, with absolute expiry. Changing the username, password or arr-mcp token ends every session. Docker keeps sessions in memory, so a restart logs everyone out.
- **The browser never gets** the arr-mcp token, the dashboard password or any Access secret, apart from your own session cookie. The app shell holds no data and no service names, and nothing from arr-mcp is served before login.
- **Service text is untrusted.** Titles and release names come from public indexers, so they are unfenced on the server and shown only as React text. `dangerouslySetInnerHTML` is banned by lint.
- **Access layer:** when `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` are set, the `Cf-Access-Jwt-Assertion` header is verified (RS256 signature against the team's keys, plus issuer, audience and expiry). Its mere presence proves nothing. It never replaces the login.
- **Worker:** `workers_dev` and `preview_urls` are off. Only the Release workflow publishes images, and only from `main`.

## Development

```bash
npm ci
npm run lint && npm run typecheck
npm run build:web        # web app -> dist/web (the Worker tests need it)
npm test                 # unit, contract and workerd tests (the contract tests need Docker)
npm run test:e2e         # Playwright (needs `npx playwright install chromium` and Docker)
npm run dev:web          # Vite dev server, proxies /api to localhost:8080
PORT=8080 ARR_MCP_URL=... ARR_MCP_TOKEN=... HARRIMAN_USERNAME=... HARRIMAN_PASSWORD=... npm run dev:node
npm run dev:worker       # wrangler dev (put the same variables in .dev.vars)
```

The contract and end-to-end tests start a real arr-mcp container (`ghcr.io/bardesss/arr-mcp`, pinned) against a stub Radarr with invented data. They never read `.env` and never contact a real media stack. The end-to-end tests move a fake clock forward to cover cache expiry, outages and expired sessions without waiting.

```
src/core/              platform-neutral: no node:* or cloudflare:* imports (enforced by ESLint)
  auth/  mcp/  panels/  store/  data.ts  app.ts
src/platform/node/     the Docker entry point and in-memory stores
src/platform/worker/   the Worker entry point and the Durable Object
src/shared/            API types and row schemas shared with the UI
web/                   the React app
test/                  unit, contract, worker, worker-stack, e2e and fixtures
```

Versions are `YYYY.M.PATCH`. CI runs lint, types, unit, contract, workerd and Playwright tests, a Worker dry run, a two-platform Docker build, and Trivy scans of the image and the source.

## Contributing

Issues and pull requests are welcome. Please keep changes small, add or update tests, and make sure `npm run lint`, `npm run typecheck`, `npm test` and `npm run test:e2e` pass. Harriman is read-only by design in this version: writes such as pause, delete or approve are out of scope.

## License

Apache-2.0
