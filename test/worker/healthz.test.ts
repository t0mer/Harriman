import { exports } from 'cloudflare:workers';
import { describe } from 'vitest';
import { healthzSuite } from '../shared/healthz.ts';

// `Exports` only knows `default` after `wrangler types`; type the one member we use.
const worker = (exports as unknown as { default: Fetcher }).default;

describe('workerd: /healthz', () =>
  healthzSuite((p, i) => worker.fetch(new Request(`https://harriman.test${p}`, i))));
