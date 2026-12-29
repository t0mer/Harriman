import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/core/app.ts';
import { parseConfig } from '../../src/core/config.ts';
import { healthzSuite } from '../shared/healthz.ts';

const app = createApp({ config: parseConfig({}) });
describe('node: /healthz', () => healthzSuite((p, i) => Promise.resolve(app.request(p, i))));

describe('parseConfig', () => {
  it('names the variable, not its value', () => {
    expect(() => parseConfig({ PORT: 'secret-junk' })).toThrow(/PORT/);
    expect(() => parseConfig({ PORT: 'secret-junk' })).not.toThrow(/secret-junk/);
  });
});
