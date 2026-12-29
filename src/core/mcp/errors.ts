export type ErrorKind =
  | 'arr_mcp_unreachable'
  | 'arr_mcp_auth' // 401
  | 'arr_mcp_forbidden' // 403: allowed_hosts or Access
  | 'timeout'
  | 'tool_error' // isError: true
  | 'bad_response';

/**
 * A failed arr-mcp call. The message says what to check and is safe to show: it never contains
 * a token, a header or an upstream body.
 */
export class McpCallError extends Error {
  readonly kind: ErrorKind;
  constructor(kind: ErrorKind, message: string) {
    super(message);
    this.name = 'McpCallError';
    this.kind = kind;
  }
}

export const MESSAGES = {
  auth: 'arr-mcp rejected the token (401). Check ARR_MCP_TOKEN: it must be a valid read-tier token.',
  forbidden:
    'arr-mcp refused the request (403). Check that the host in ARR_MCP_URL is listed in arr-mcp auth.allowed_hosts.',
  access:
    'Cloudflare Access is blocking arr-mcp. Check ARR_MCP_ACCESS_CLIENT_ID and ARR_MCP_ACCESS_CLIENT_SECRET and that the Access policy allows that service token.',
  unreachable: 'arr-mcp is not reachable. Check ARR_MCP_URL and that arr-mcp is running.',
  timeout: 'arr-mcp did not answer in time. Check that it is running, or raise ARR_MCP_TIMEOUT_MS.',
  redirect: 'arr-mcp answered with a redirect. Redirects are never followed; check ARR_MCP_URL.',
  tool: 'arr-mcp reported an error for this request. Check the arr-mcp logs.',
  bad: 'arr-mcp sent a response Harriman could not understand.',
} as const;

/**
 * The text shown for an arr-mcp tool failure. Upstream text can carry hosts and keys, so it is never
 * forwarded. The one failure a user can fix themselves is recognised and answered with fixed text.
 */
export function toolErrorMessage(content: unknown): string {
  const text = Array.isArray(content)
    ? content.map((c) => (c && typeof c === 'object' && typeof (c as { text?: unknown }).text === 'string' ? (c as { text: string }).text : '')).join(' ')
    : '';
  if (/no user was named and none is configured/i.test(text)) {
    return 'arr-mcp has no default user for this service. Set services.seerr.default_user in arr-mcp\'s config.yaml (the Seerr user whose requests to show).';
  }
  return MESSAGES.tool;
}
