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
    command: `mkdir -p dist/e2e && ln -sfn ../web dist/e2e/public && cd dist/e2e && node --experimental-strip-types --no-warnings ../../test/e2e/harness.ts`,
    url: `http://127.0.0.1:${PORT}/healthz`,
    reuseExistingServer: false,
    timeout: 180_000, // pulls and starts the arr-mcp container
    gracefulShutdown: { signal: 'SIGTERM', timeout: 20_000 },
  },
  projects: [
    { name: 'mobile-light', use: { viewport: { width: 360, height: 740 }, colorScheme: 'light' } },
    { name: 'desktop-dark', use: { viewport: { width: 1440, height: 900 }, colorScheme: 'dark' } },
  ],
});
