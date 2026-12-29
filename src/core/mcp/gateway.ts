import { Client, StreamableHTTPClientTransport, type FetchLike } from '@modelcontextprotocol/client';
import { MESSAGES, McpCallError, toolErrorMessage } from './errors.ts';
import { assertAllowedTool, type AllowedTool } from './tools.ts';
import { deepUnfence } from './unfence.ts';

export type GatewayOptions = {
  /** Full arr-mcp URL including /mcp. */
  url: string;
  token: string;
  accessId?: string | undefined;
  accessSecret?: string | undefined;
  timeoutMs: number;
  version: string;
  /** Defaults to the global fetch. Injectable for tests. */
  fetch?: typeof fetch;
  /** Declare the MCP UI extension (needed for poster cards on protocol 2026-07-28). Default true. */
  declareUi?: boolean;
};

export type ToolResult = {
  /** `structuredContent`, unfenced. The text block is never parsed. */
  data: unknown;
  /** `_meta["arr-mcp/cards"]`, unfenced, when arr-mcp sent it. */
  cards?: unknown;
};

export type Gateway = {
  call(tool: AllowedTool, args: Record<string, unknown>): Promise<ToolResult>;
  listTools(): Promise<string[]>;
  close(): Promise<void>;
};

const CARDS_KEY = 'arr-mcp/cards';

/** Maps an HTTP response from arr-mcp to an error, before the SDK sees it. */
function checkResponse(res: Response): void {
  const { status } = res;
  const fail = (e: McpCallError): never => {
    void res.body?.cancel().catch(() => {}); // free the connection; the body is never read
    throw e;
  };
  if (status >= 300 && status < 400) {
    let host = '';
    try {
      host = new URL(res.headers.get('location') ?? '', 'http://placeholder.invalid').hostname;
    } catch { /* unparsable Location: treated as an ordinary redirect */ }
    const access = host === 'cloudflareaccess.com' || host.endsWith('.cloudflareaccess.com');
    return fail(new McpCallError(access ? 'arr_mcp_forbidden' : 'bad_response', access ? MESSAGES.access : MESSAGES.redirect));
  }
  if (status === 401) return fail(new McpCallError('arr_mcp_auth', MESSAGES.auth));
  if (status === 403) return fail(new McpCallError('arr_mcp_forbidden', MESSAGES.forbidden));
  if (status === 502 || status === 503 || status === 504) return fail(new McpCallError('arr_mcp_unreachable', MESSAGES.unreachable));
  // arr-mcp never answers a successful call with HTML; that is an Access login page. Other HTML
  // (a tunnel or proxy error page on 4xx/5xx) is not Access, so it is not labelled as such.
  if (status < 400 && (res.headers.get('content-type') ?? '').toLowerCase().includes('text/html')) {
    return fail(new McpCallError('arr_mcp_forbidden', MESSAGES.access));
  }
}

const NETWORK_ERROR = /fetch failed|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ECONNRESET|network connection lost|network connection failed|connection refused|disconnected/i;

function toCallError(err: unknown): McpCallError {
  if (err instanceof McpCallError) return err;
  // The SDK may wrap what our fetch threw.
  const cause = (err as { cause?: unknown } | null)?.cause;
  if (cause instanceof McpCallError) return cause;
  const name = (err as { name?: string } | null)?.name ?? '';
  const message = String((err as { message?: string } | null)?.message ?? '');
  if (name === 'TimeoutError' || name === 'AbortError' || /timed out|aborted due to timeout|operation was aborted/i.test(message)) {
    return new McpCallError('timeout', MESSAGES.timeout);
  }
  // Network failures read differently on each runtime (undici, workerd), and the SDK may wrap them.
  const cause2 = String((cause as { message?: string } | undefined)?.message ?? '');
  if (NETWORK_ERROR.test(message) || NETWORK_ERROR.test(cause2)) {
    return new McpCallError('arr_mcp_unreachable', MESSAGES.unreachable);
  }
  return new McpCallError('bad_response', MESSAGES.bad);
}

export function createGateway(opts: GatewayOptions): Gateway {
  const baseFetch: typeof fetch = opts.fetch ?? ((input, init) => fetch(input, init));

  // Every request: our credentials, a hard timeout, and no redirects (so credentials can never
  // be sent to another host).
  const guardedFetch: FetchLike = async (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set('authorization', `Bearer ${opts.token}`);
    if (opts.accessId && opts.accessSecret) {
      headers.set('cf-access-client-id', opts.accessId);
      headers.set('cf-access-client-secret', opts.accessSecret);
    }
    const timeout = AbortSignal.timeout(opts.timeoutMs);
    const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    const res = await baseFetch(input as RequestInfo, { ...init, headers, signal, redirect: 'manual' });
    checkResponse(res);
    return res;
  };

  let connecting: Promise<Client> | undefined;
  const connect = (): Promise<Client> =>
    (connecting ??= (async () => {
      const client = new Client(
        { name: 'harriman', version: opts.version },
        {
          capabilities:
            opts.declareUi === false
              ? {}
              : { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } },
          versionNegotiation: { mode: 'auto' },
        } as never,
      );
      await client.connect(new StreamableHTTPClientTransport(new URL(opts.url), { fetch: guardedFetch }));
      return client;
    })());

  // Only the connection that failed is torn down; a newer one that another call built meanwhile
  // is left alone (otherwise one failure cascades into closing healthy clients).
  const reset = async (failed?: Promise<Client>) => {
    if (failed !== undefined && connecting !== failed) {
      try { await (await failed).close(); } catch { /* already broken */ }
      return;
    }
    const c = connecting;
    connecting = undefined;
    try {
      await (await c)?.close();
    } catch { /* already broken: nothing to clean up */ }
  };

  return {
    async call(tool, args) {
      assertAllowedTool(tool);
      const attempt = connect();
      let client: Client;
      try {
        client = await attempt;
      } catch (err) {
        // The connection itself failed: drop it so the next call builds a new one.
        const mapped = toCallError(err);
        await reset(attempt);
        throw mapped;
      }
      try {
        const res = await client.callTool({ name: tool, arguments: args }, { timeout: opts.timeoutMs });
        if (res.isError) {
          // Upstream error text can carry hosts and URLs; it is deliberately not forwarded.
          throw new McpCallError('tool_error', toolErrorMessage(res.content));
        }
        const data = res.structuredContent;
        if (data === null || typeof data !== 'object') throw new McpCallError('bad_response', MESSAGES.bad);
        const cards = (res._meta as Record<string, unknown> | undefined)?.[CARDS_KEY];
        return { data: deepUnfence(data), ...(cards === undefined ? {} : { cards: deepUnfence(cards) }) };
      } catch (err) {
        // arr-mcp is stateless request/response, so a failed or timed-out call says nothing about
        // the client; other calls share it and must not be torn down with it.
        throw toCallError(err);
      }
    },
    async listTools() {
      const attempt = connect();
      try {
        const client = await attempt;
        return (await client.listTools()).tools.map((t) => t.name);
      } catch (err) {
        const mapped = toCallError(err);
        await reset(attempt);
        throw mapped;
      }
    },
    close: () => reset(),
  };
}

/** Builds the gateway from validated configuration. Shared by both platforms. */
export function gatewayFromConfig(
  config: { ARR_MCP_URL: string; ARR_MCP_TOKEN: string; ARR_MCP_TIMEOUT_MS: number; ARR_MCP_ACCESS_CLIENT_ID?: string | undefined; ARR_MCP_ACCESS_CLIENT_SECRET?: string | undefined },
  version: string,
): Gateway {
  return createGateway({
    url: config.ARR_MCP_URL,
    token: config.ARR_MCP_TOKEN,
    accessId: config.ARR_MCP_ACCESS_CLIENT_ID,
    accessSecret: config.ARR_MCP_ACCESS_CLIENT_SECRET,
    timeoutMs: config.ARR_MCP_TIMEOUT_MS,
    version,
  });
}
