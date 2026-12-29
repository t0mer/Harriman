import { describe, expect, it } from 'vitest';
import { createLogger } from '../../src/core/log.ts';

const run = (level: 'debug' | 'info' | 'warn' | 'error') => {
  const out: string[] = [];
  const log = createLogger(level, (line) => out.push(line));
  log({ level: 'debug', event: 'd' });
  log({ level: 'info', event: 'i' });
  log({ level: 'warn', event: 'w' });
  log({ level: 'error', event: 'e' });
  log({ event: 'no-level' });
  return out.map((l) => (JSON.parse(l) as { event: string }).event);
};

describe('logger', () => {
  it('writes one JSON object per line and filters by LOG_LEVEL', () => {
    expect(run('debug')).toEqual(['d', 'i', 'w', 'e', 'no-level']);
    expect(run('info')).toEqual(['i', 'w', 'e', 'no-level']);
    expect(run('warn')).toEqual(['w', 'e']);
    expect(run('error')).toEqual(['e']);
  });
  it('treats an event without a level as info', () => {
    expect(run('warn')).not.toContain('no-level');
  });
});
