import { env } from 'cloudflare:workers';
import { describe } from 'vitest';
import { panelsSuite } from '../shared/panels.ts';
import { worker } from '../worker/worker.ts';

const control = (env as unknown as { CONTROL_URL: string }).CONTROL_URL;

describe('workerd: panel API against a real arr-mcp', () =>
  panelsSuite({
    call: (u, i) => worker.fetch(new Request(u, i)),
    ipHeader: 'cf-connecting-ip',
    stopArrMcp: async () => void (await fetch(`${control}/stop-arr-mcp`, { method: 'POST' })),
  }));
