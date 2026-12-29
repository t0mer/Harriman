import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { McpCallError } from '../../src/core/mcp/errors.ts';
import { createGateway } from '../../src/core/mcp/gateway.ts';

const servers: Server[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) {
    s.closeAllConnections();
    s.close();
  }
});

type Seen = { headers: IncomingHttpHeaders; url: string }[];
async function serve(handler: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void) {
  const seen: Seen = [];
  const server = createServer((req, res) => {
    seen.push({ headers: req.headers, url: req.url ?? '' });
    handler(req, res);
  });
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`, seen };
}
const gw = (url: string, over: Record<string, unknown> = {}) =>
  createGateway({ url, token: 'tok-secret-value', timeoutMs: 2000, version: 'test', ...over });
const kindOf = async (p: Promise<unknown>) => ((await p.then(() => undefined, (e: unknown) => e)) as McpCallError | undefined);

describe('gateway: tool allowlist', () => {
  it('refuses a tool that is not allowed before any network traffic', async () => {
    const { url, seen } = await serve((_q, r) => r.end());
    await expect(gw(url).call('delete_media' as never, {})).rejects.toThrow(/not allowed/);
    expect(seen).toHaveLength(0);
  });
});

describe('gateway: error mapping', () => {
  it('401 -> arr_mcp_auth', async () => {
    const { url } = await serve((_q, r) => void r.writeHead(401).end('no'));
    const e = await kindOf(gw(url).call('get_stack_health', {}));
    expect(e).toBeInstanceOf(McpCallError);
    expect(e?.kind).toBe('arr_mcp_auth');
    expect(e?.message).toMatch(/ARR_MCP_TOKEN/);
  });
  it('403 -> arr_mcp_forbidden and the message points at allowed_hosts', async () => {
    const { url } = await serve((_q, r) => void r.writeHead(403).end('no'));
    const e = await kindOf(gw(url).call('get_stack_health', {}));
    expect(e?.kind).toBe('arr_mcp_forbidden');
    expect(e?.message).toMatch(/allowed_hosts/);
  });
  it('503 -> arr_mcp_unreachable', async () => {
    const { url } = await serve((_q, r) => void r.writeHead(503).end('repair mode'));
    expect((await kindOf(gw(url).call('get_stack_health', {})))?.kind).toBe('arr_mcp_unreachable');
  });
  it('connection refused -> arr_mcp_unreachable', async () => {
    const { url } = await serve((_q, r) => r.end());
    const dead = url.replace(/:\d+\//, ':1/');
    expect((await kindOf(gw(dead).call('get_stack_health', {})))?.kind).toBe('arr_mcp_unreachable');
  });
  it('a server that never answers -> timeout', async () => {
    const { url } = await serve(() => { /* hang */ });
    const started = Date.now();
    const e = await kindOf(gw(url, { timeoutMs: 400 }).call('get_stack_health', {}));
    expect(e?.kind).toBe('timeout');
    expect(Date.now() - started).toBeLessThan(5000);
  });
  it('a Cloudflare Access redirect -> arr_mcp_forbidden, and the redirect is NOT followed', async () => {
    const target = await serve((_q, r) => void r.end('should never be reached'));
    const { url } = await serve((_q, r) => void r.writeHead(302, { location: target.url.replace('127.0.0.1', 'localhost') }).end());
    const e1 = await kindOf(gw(url).call('get_stack_health', {}));
    expect(e1?.kind).toBe('bad_response'); // a redirect to an unknown place is not followed
    expect(target.seen).toHaveLength(0);
    const { url: accessUrl } = await serve((_q, r) => void r.writeHead(302, { location: 'https://team.cloudflareaccess.com/cdn-cgi/access/login/x' }).end());
    const e2 = await kindOf(gw(accessUrl).call('get_stack_health', {}));
    expect(e2?.kind).toBe('arr_mcp_forbidden');
    expect(e2?.message).toMatch(/Access/);
  });
  it('an HTML page (an Access login served as 200) -> arr_mcp_forbidden, not bad_response', async () => {
    const { url } = await serve((_q, r) => void r.writeHead(200, { 'content-type': 'text/html' }).end('<html>Sign in with Cloudflare Access</html>'));
    expect((await kindOf(gw(url).call('get_stack_health', {})))?.kind).toBe('arr_mcp_forbidden');
  });
  it('garbage JSON -> bad_response', async () => {
    const { url } = await serve((_q, r) => void r.writeHead(200, { 'content-type': 'application/json' }).end('{"nope":true}'));
    expect((await kindOf(gw(url).call('get_stack_health', {})))?.kind).toBe('bad_response');
  });
});

describe('gateway: runtime-specific network errors', () => {
  it.each([
    'Network connection lost.', // workerd
    'fetch failed', // Node/undici
    'connect ECONNREFUSED 127.0.0.1:6060',
    'getaddrinfo ENOTFOUND arr-mcp',
    'Connection refused (os error 111)',
    'The connection was closed unexpectedly: disconnected',
  ])('%s -> arr_mcp_unreachable', async (message) => {
    const g = createGateway({ url: 'http://127.0.0.1:1/mcp', token: 't', timeoutMs: 1000, version: 'test', fetch: () => Promise.reject(new Error(message)) });
    expect((await kindOf(g.call('get_stack_health', {})))?.kind).toBe('arr_mcp_unreachable');
  });
  it('an unrecognised error is bad_response, and its text is not shown', async () => {
    const g = createGateway({ url: 'http://127.0.0.1:1/mcp', token: 't', timeoutMs: 1000, version: 'test', fetch: () => Promise.reject(new Error('weird internal thing with Bearer abc')) });
    const e = await kindOf(g.call('get_stack_health', {}));
    expect(e?.kind).toBe('bad_response');
    expect(e?.message).not.toMatch(/weird|abc/);
  });
});

describe('gateway: credentials', () => {
  it('sends the bearer token and, when configured, the Access service token, never in the URL', async () => {
    const { url, seen } = await serve((_q, r) => void r.writeHead(401).end());
    await kindOf(gw(url, { accessId: 'id.access', accessSecret: 'access-secret' }).call('get_stack_health', {}));
    const h = seen[0]!.headers;
    expect(h['authorization']).toBe('Bearer tok-secret-value');
    expect(h['cf-access-client-id']).toBe('id.access');
    expect(h['cf-access-client-secret']).toBe('access-secret');
    expect(seen[0]!.url).not.toMatch(/token|tok-secret/);
  });
  it('omits the Access headers when not configured', async () => {
    const { url, seen } = await serve((_q, r) => void r.writeHead(401).end());
    await kindOf(gw(url).call('get_stack_health', {}));
    expect(seen[0]!.headers['cf-access-client-id']).toBeUndefined();
  });
  it('never puts the token or Access secret in an error message', async () => {
    const { url } = await serve((_q, r) => void r.writeHead(401).end('body mentions tok-secret-value'));
    const e = await kindOf(gw(url, { accessId: 'id.access', accessSecret: 'access-secret' }).call('get_stack_health', {}));
    expect(JSON.stringify([e?.message, e?.kind])).not.toMatch(/tok-secret-value|access-secret/);
  });
});

describe('gateway: HTTP response mapping', () => {
  it('an HTML error page on a 404 (tunnel path not exposed) is not labelled as Cloudflare Access', async () => {
    const s = await serve((_q, res) => void res.writeHead(404, { 'content-type': 'text/html' }).end('<html>nope</html>'));
    const e = await kindOf(gw(s.url).call('get_stack_health', {}));
    expect(e?.kind).not.toBe('arr_mcp_forbidden');
  });
  it('an HTML page on a 200 is the Access login page', async () => {
    const s = await serve((_q, res) => void res.writeHead(200, { 'content-type': 'text/html' }).end('<html>login</html>'));
    expect((await kindOf(gw(s.url).call('get_stack_health', {})))?.kind).toBe('arr_mcp_forbidden');
  });
  it('a host that merely ends in cloudflareaccess.com is not Access', async () => {
    const s = await serve((_q, res) => void res.writeHead(302, { location: 'https://evilcloudflareaccess.com/x' }).end());
    expect((await kindOf(gw(s.url).call('get_stack_health', {})))?.kind).toBe('bad_response');
  });
  it('a real *.cloudflareaccess.com redirect is Access', async () => {
    const s = await serve((_q, res) => void res.writeHead(302, { location: 'https://team.cloudflareaccess.com/login' }).end());
    expect((await kindOf(gw(s.url).call('get_stack_health', {})))?.kind).toBe('arr_mcp_forbidden');
  });
});
