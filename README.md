# Harriman

A read-only dashboard for a self-hosted media stack, built on top of [arr-mcp](https://github.com/t0mer/arr-mcp). It ships as a Docker image and as a Cloudflare Worker from one codebase.

> **Status: early development (milestone M0).** Only `/healthz` exists. There is no login or data yet, so do not expose this to a network.

## Development

```bash
npm ci
npm run lint && npm run typecheck && npm test
PORT=8080 npm run dev:node     # Node
npm run dev:worker             # Cloudflare Worker via wrangler
```

## License

Apache-2.0
