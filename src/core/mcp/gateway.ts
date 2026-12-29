import { Client, StreamableHTTPClientTransport, type FetchLike } from '@modelcontextprotocol/client';
import { MESSAGES, McpCallError } from './errors.ts';
import { assertAllowedTool, type AllowedTool } from './tools.ts';
import { deepUnfence, unfence } from './unfence.ts';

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
  if (status >= 300 && status < 400) {
    const location = res.headers.get('location') ?? '';
    let host = '';
    try {
      host = new URL(location, 'http://placeholder.invalid').hostname;
    } catch { /* unparsable Location: treated as an ordinary redirect */ }
    throw new McpCallError(host.endsWith('cloudflareaccess.com') ? 'arr_mcp_forbidden' : 'bad_response',
      host.endsWith('cloudflareaccess.com') ? MESSAGES.access : MESSAGES.redirect);
  }
  if (status === 401) throw new McpCallError('arr_mcp_auth', MESSAGES.auth);
  if (status === 403) throw new McpCallError('arr_mcp_forbidden', MESSAGES.forbidden);
  if (status === 502 || status === 503 || status === 504) throw new McpCallError('arr_mcp_unreachable', MESSAGES.unreachable);
  // arr-mcp never answers with HTML; an HTML page here is an Access (or proxy) login page.
  if ((res.headers.get('content-type') ?? '').toLowerCase().includes('text/html')) {
    throw new McpCallError('arr_mcp_forbidden', MESSAGES.access);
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
  if (name === 'TimeoutError' || name === 'AbortError' || /timed out|timeout/i.test(message)) {
    return new McpCallError('timeout', MESSAGES.timeout);
  }
  // Network failures read differently on each runtime (undici, workerd), and the SDK may wrap them.
  const cause2 = String((cause as { message?: string } | undefined)?.message ?? '');
  if (err instanceof TypeError || NETWORK_ERROR.test(message) || NETWORK_ERROR.test(cause2)) {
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

  const reset = async () => {
    const c = connecting;
    connecting = undefined;
    try {
      await (await c)?.close();
    } catch { /* already broken: nothing to clean up */ }
  };

  return {
    async call(tool, args) {
      assertAllowedTool(tool);
      try {
        const client = await connect();
        const res = await client.callTool({ name: tool, arguments: args }, { timeout: opts.timeoutMs });
        if (res.isError) {
          const first = Array.isArray(res.content) ? (res.content.find((c) => c.type === 'text') as { text?: string } | undefined) : undefined;
          throw new McpCallError('tool_error', unfence(first?.text ?? 'arr-mcp reported an error').slice(0, 300));
        }
        const data = res.structuredContent;
        if (data === null || typeof data !== 'object') throw new McpCallError('bad_response', MESSAGES.bad);
        const cards = (res._meta as Record<string, unknown> | undefined)?.[CARDS_KEY];
        return { data: deepUnfence(data), ...(cards === undefined ? {} : { cards: deepUnfence(cards) }) };
      } catch (err) {
        const mapped = toCallError(err);
        // A broken connection is rebuilt on the next call; a tool error leaves it intact.
        if (mapped.kind !== 'tool_error') await reset();
        throw mapped;
      }
    },
    async listTools() {
      try {
        const client = await connect();
        return (await client.listTools()).tools.map((t) => t.name);
      } catch (err) {
        const mapped = toCallError(err);
        await reset();
        throw mapped;
      }
    },
    close: reset,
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
