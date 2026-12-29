import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';
import { startControl } from './test/fixtures/stack/control.ts';
import { startStack } from './test/fixtures/stack/stack.ts';

const goodVars = {
  ARR_MCP_URL: 'http://arr-mcp:6060/mcp',
  ARR_MCP_TOKEN: 'arr-token-for-tests',
  HARRIMAN_USERNAME: 'walter',
  HARRIMAN_PASSWORD: 'correct horse battery',
};
const worker = (name: string, include: string, bindings: Record<string, string>) => ({
  plugins: [cloudflareTest({ wrangler: { configPath: './wrangler.jsonc' }, miniflare: { bindings } })],
  test: { name, include: [include] },
});

// The Worker needs arr-mcp's URL and token as bindings before it starts, so this project starts
// the fixture stack inside the plugin's options function (only when this project actually runs).
const workerWithStack = (name: string, include: string) => ({
  plugins: [
    cloudflareTest(async () => {
      const stack = await startStack();
      const control = await startControl(stack);
      return {
        wrangler: { configPath: './wrangler.jsonc' },
        miniflare: { bindings: { ...goodVars, ARR_MCP_URL: stack.url, ARR_MCP_TOKEN: stack.token, ARR_MCP_TIMEOUT_MS: '5000', CONTROL_URL: control.url } },
      };
    }),
  ],
  test: { name, include: [include], testTimeout: 120_000, hookTimeout: 120_000 },
});

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'node', include: ['test/unit/**/*.test.ts'] } },
      // Real arr-mcp in Docker against a stub Radarr. Needs Docker; never touches a real stack.
      { test: { name: 'contract', include: ['test/contract/**/*.test.ts'], testTimeout: 120_000, hookTimeout: 120_000, fileParallelism: false } },
      workerWithStack('workerd-stack', 'test/worker-stack/*.test.ts'),
      worker('workerd', 'test/worker/*.test.ts', goodVars),
      // Password too short: the Worker must fail closed instead of opening up.
      worker('workerd-misconfigured', 'test/worker-misconfigured/*.test.ts', { ...goodVars, HARRIMAN_PASSWORD: 'tooshort' }),
    ],
  },
});
