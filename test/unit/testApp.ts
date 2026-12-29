import type { Context } from 'hono';
import { createApp, type Deps } from '../../src/core/app.ts';
import { parseConfig } from '../../src/core/config.ts';
import { MemoryLoginThrottle, MemorySessionStore } from '../../src/platform/node/memoryStore.ts';
import { TEST_PASS, TEST_USER } from '../shared/auth.ts';

export const baseEnv = {
  ARR_MCP_URL: 'http://arr-mcp:6060/mcp',
  ARR_MCP_TOKEN: 'arr-token-for-tests',
  HARRIMAN_USERNAME: TEST_USER,
  HARRIMAN_PASSWORD: TEST_PASS,
};

export const testIp = (c: Context): string => c.req.header('x-test-ip') ?? 'unknown';

export function makeApp(over: Partial<Deps> & { env?: Record<string, string> } = {}) {
  const { env, ...rest } = over;
  const store = new MemorySessionStore();
  const throttle = new MemoryLoginThrottle();
  const app = createApp({
    config: parseConfig({ ...baseEnv, ...env }),
    sessions: store,
    throttle,
    clientAddress: testIp,
    secureCookie: false,
    version: 'test',
    ...rest,
  });
  return { app, store, throttle };
}
