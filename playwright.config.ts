import { defineConfig } from '@playwright/test';

const PORT = 18900;
export default defineConfig({
  testDir: 'test/e2e',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: { baseURL: `http://127.0.0.1:${PORT}` },
  webServer: {
    // Same layout as the Docker image: the built shell is served from ./public next to the server.
    command: `mkdir -p dist/e2e && ln -sfn ../web dist/e2e/public && cd dist/e2e && node --experimental-strip-types --no-warnings ../../src/platform/node/main.ts`,
    url: `http://127.0.0.1:${PORT}/healthz`,
    reuseExistingServer: false,
    env: {
      PORT: String(PORT),
      ARR_MCP_URL: 'http://arr-mcp.invalid:6060/mcp',
      ARR_MCP_TOKEN: 'e2e-token-not-real',
      HARRIMAN_USERNAME: 'walter',
      HARRIMAN_PASSWORD: 'correct horse battery',
    },
  },
  projects: [
    { name: 'mobile-light', use: { viewport: { width: 360, height: 740 }, colorScheme: 'light' } },
    { name: 'desktop-dark', use: { viewport: { width: 1440, height: 900 }, colorScheme: 'dark' } },
  ],
});
