import { describe } from 'vitest';
import { createApp } from '../../src/core/app.ts';
import { parseConfig } from '../../src/core/config.ts';
import { healthzSuite } from '../shared/healthz.ts';

const app = createApp({ config: parseConfig({ ARR_MCP_URL: 'http://x/mcp', ARR_MCP_TOKEN: 't', HARRIMAN_USERNAME: 'u', HARRIMAN_PASSWORD: 'p'.repeat(12) }) });
describe('node: /healthz', () => healthzSuite((p, i) => Promise.resolve(app.request(p, i))));
