import { afterAll, beforeAll, describe } from 'vitest';
import { createApp } from '../../src/core/app.ts';
import { parseConfig } from '../../src/core/config.ts';
import { gatewayFromConfig } from '../../src/core/mcp/gateway.ts';
import { createRefresher } from '../../src/core/store/refresh.ts';
import { MemoryLoginThrottle, MemorySessionStore, MemorySnapshotStore } from '../../src/platform/node/memoryStore.ts';
import { startStack, type Stack } from '../fixtures/stack/stack.ts';
import { TEST_PASS, TEST_USER } from '../shared/auth.ts';
import { panelsSuite } from '../shared/panels.ts';
import { testIp } from '../unit/testApp.ts';

let stack: Stack;
let app: ReturnType<typeof createApp>;
beforeAll(async () => {
  stack = await startStack();
  const config = parseConfig({
    ARR_MCP_URL: stack.url, ARR_MCP_TOKEN: stack.token, ARR_MCP_TIMEOUT_MS: '5000',
    HARRIMAN_USERNAME: TEST_USER, HARRIMAN_PASSWORD: TEST_PASS,
  });
  app = createApp({
    config, gateway: gatewayFromConfig(config, 'contract'), refresher: createRefresher({ store: new MemorySnapshotStore(), now: Date.now, log: () => {} }), sessions: new MemorySessionStore(),
    throttle: new MemoryLoginThrottle(), clientAddress: testIp, secureCookie: false, version: 'contract',
  });
});
afterAll(() => stack?.stop());

describe('node: panel API against a real arr-mcp', () =>
  panelsSuite({
    call: (u, i) => Promise.resolve(app.request(u, i)),
    ipHeader: 'x-test-ip',
    secret: () => stack.token,
    stopArrMcp: () => Promise.resolve(stack.stopArrMcp()),
  }));
