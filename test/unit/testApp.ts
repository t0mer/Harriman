import type { Context } from 'hono';
import { createApp, type Deps } from '../../src/core/app.ts';
import { parseConfig } from '../../src/core/config.ts';
import { createRefresher } from '../../src/core/store/refresh.ts';
import { McpCallError } from '../../src/core/mcp/errors.ts';
import type { Gateway } from '../../src/core/mcp/gateway.ts';
import { MemoryLoginThrottle, MemorySessionStore, MemorySnapshotStore } from '../../src/platform/node/memoryStore.ts';
import { TEST_PASS, TEST_USER } from '../shared/auth.ts';

export const baseEnv = {
  ARR_MCP_URL: 'http://arr-mcp:6060/mcp',
  ARR_MCP_TOKEN: 'arr-token-for-tests',
  HARRIMAN_USERNAME: TEST_USER,
  HARRIMAN_PASSWORD: TEST_PASS,
};

export const testIp = (c: Context): string => c.req.header('x-test-ip') ?? 'unknown';

/** Default gateway for tests that do not care about arr-mcp: it is simply unreachable. */
export const downGateway: Gateway = {
  call: () => Promise.reject(new McpCallError('arr_mcp_unreachable', 'down')),
  listTools: () => Promise.resolve([]),
  close: () => Promise.resolve(),
};

export function makeApp(over: Partial<Deps> & { env?: Record<string, string> } = {}) {
  const { env, ...rest } = over;
  const store = new MemorySessionStore();
  const throttle = new MemoryLoginThrottle();
  const app = createApp({
    config: parseConfig({ ...baseEnv, ...env }),
    gateway: downGateway,
    refresher: createRefresher({ store: new MemorySnapshotStore(), now: over.clock ?? Date.now, log: () => {} }),
    sessions: store,
    throttle,
    clientAddress: testIp,
    secureCookie: false,
    version: 'test',
    ...rest,
  });
  return { app, store, throttle };
}
