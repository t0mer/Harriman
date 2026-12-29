import { describe, expect, it } from 'vitest';
import { resolveEnv } from '../../src/platform/node/env.ts';

const files: Record<string, string> = { '/run/secrets/pw': 'from-a-file-pw\n', '/run/secrets/tok': 'tok-from-file' };
const read = (p: string) => {
  const v = files[p];
  if (v === undefined) throw new Error('ENOENT');
  return v;
};

describe('resolveEnv', () => {
  it('reads <NAME>_FILE for secrets and strips the trailing newline', () => {
    const env = resolveEnv({ HARRIMAN_PASSWORD_FILE: '/run/secrets/pw', ARR_MCP_TOKEN_FILE: '/run/secrets/tok' }, read);
    expect(env.HARRIMAN_PASSWORD).toBe('from-a-file-pw');
    expect(env.ARR_MCP_TOKEN).toBe('tok-from-file');
  });
  it('rejects setting both forms, naming the variable only', () => {
    const run = () => resolveEnv({ HARRIMAN_PASSWORD: 'inline-secret', HARRIMAN_PASSWORD_FILE: '/run/secrets/pw' }, read);
    expect(run).toThrow(/HARRIMAN_PASSWORD/);
    expect(run).not.toThrow(/inline-secret/);
  });
  it('reports an unreadable file without leaking contents', () => {
    expect(() => resolveEnv({ ARR_MCP_TOKEN_FILE: '/nope' }, read)).toThrow(/ARR_MCP_TOKEN_FILE/);
  });
  it('also reads the Access service token secrets from files', () => {
    const files2: Record<string, string> = { '/s/id': 'abc.access\n', '/s/sec': 'shh\n' };
    const env = resolveEnv({ ARR_MCP_ACCESS_CLIENT_ID_FILE: '/s/id', ARR_MCP_ACCESS_CLIENT_SECRET_FILE: '/s/sec' }, (p) => files2[p] as string);
    expect(env.ARR_MCP_ACCESS_CLIENT_ID).toBe('abc.access');
    expect(env.ARR_MCP_ACCESS_CLIENT_SECRET).toBe('shh');
  });
  it('leaves other variables alone', () => {
    expect(resolveEnv({ PORT: '9', HARRIMAN_USERNAME: 'u' }, read)).toEqual({ PORT: '9', HARRIMAN_USERNAME: 'u' });
  });
});
