import { describe } from 'vitest';
import { healthzSuite } from '../shared/healthz.ts';
import { worker } from './worker.ts';

describe('workerd: /healthz', () => healthzSuite((p, i) => worker.fetch(new Request(`https://harriman.test${p}`, i))));
