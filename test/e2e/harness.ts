// Started by Playwright. Runs a real arr-mcp container against a stub Radarr (invented data),
// the Harriman server on top of it, and a local control endpoint for the tests. The clock can be
// moved forward so cache and session expiry do not need real waiting. Never reads .env.
import { startControl } from '../fixtures/stack/control.ts';
import { startStack } from '../fixtures/stack/stack.ts';

const realNow = Date.now.bind(Date);
let offset = 0;
Date.now = () => realNow() + offset;

const stack = await startStack({ hostile: process.env['E2E_CLEAN'] !== '1' });
const control = await startControl(stack, { port: 18901, onAdvance: (ms) => void (offset += ms) });

Object.assign(process.env, {
  PORT: '18900',
  ARR_MCP_URL: stack.url,
  ARR_MCP_TOKEN: stack.token,
  ARR_MCP_TIMEOUT_MS: '5000',
  HARRIMAN_USERNAME: 'walter',
  HARRIMAN_PASSWORD: 'correct horse battery',
});

const stop = async () => {
  control.close();
  await stack.stop();
  process.exit(0);
};
process.on('SIGTERM', () => void stop());
process.on('SIGINT', () => void stop());

await import('../../src/platform/node/main.ts');
