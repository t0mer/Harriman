import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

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

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'node', include: ['test/unit/**/*.test.ts'] } },
      // Real arr-mcp in Docker against a stub Radarr. Needs Docker; never touches a real stack.
      { test: { name: 'contract', include: ['test/contract/**/*.test.ts'], testTimeout: 120_000, hookTimeout: 120_000, fileParallelism: false } },
      worker('workerd', 'test/worker/*.test.ts', goodVars),
      // Password too short: the Worker must fail closed instead of opening up.
      worker('workerd-misconfigured', 'test/worker-misconfigured/*.test.ts', { ...goodVars, HARRIMAN_PASSWORD: 'tooshort' }),
    ],
  },
});
