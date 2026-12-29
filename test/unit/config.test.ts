import { describe, expect, it } from 'vitest';
import { parseConfig } from '../../src/core/config.ts';

const ok = {
  ARR_MCP_URL: 'http://arr-mcp:6060/mcp',
  ARR_MCP_TOKEN: 'tok-tok-tok',
  HARRIMAN_USERNAME: 'walter',
  HARRIMAN_PASSWORD: 'correct horse battery',
};

describe('parseConfig', () => {
  it('applies defaults', () => {
    const c = parseConfig(ok);
    expect(c).toMatchObject({ PORT: 8080, SESSION_DAYS: 30, COOKIE_SECURE: false, DEFAULT_THEME: 'system', ALLOWED_HOSTS: [], LOG_LEVEL: 'info' });
  });
  it.each(['ARR_MCP_URL', 'ARR_MCP_TOKEN', 'HARRIMAN_USERNAME', 'HARRIMAN_PASSWORD'])('requires %s', (k) => {
    const env: Record<string, string> = { ...ok };
    delete env[k];
    expect(() => parseConfig(env)).toThrow(new RegExp(k));
  });
  it('rejects a short password without echoing it', () => {
    const run = () => parseConfig({ ...ok, HARRIMAN_PASSWORD: 'short-pw' });
    expect(run).toThrow(/HARRIMAN_PASSWORD/);
    expect(run).not.toThrow(/short-pw/);
  });
  it('rejects long usernames and non-http URL schemes', () => {
    expect(() => parseConfig({ ...ok, HARRIMAN_USERNAME: 'x'.repeat(65) })).toThrow(/HARRIMAN_USERNAME/);
    expect(() => parseConfig({ ...ok, ARR_MCP_URL: 'file:///etc/passwd' })).toThrow(/ARR_MCP_URL/);
  });
  it('bounds SESSION_DAYS to 1..90', () => {
    expect(() => parseConfig({ ...ok, SESSION_DAYS: '0' })).toThrow(/SESSION_DAYS/);
    expect(() => parseConfig({ ...ok, SESSION_DAYS: '91' })).toThrow(/SESSION_DAYS/);
    expect(parseConfig({ ...ok, SESSION_DAYS: '90' }).SESSION_DAYS).toBe(90);
  });
  it('parses booleans strictly and ALLOWED_HOSTS as a list', () => {
    expect(parseConfig({ ...ok, COOKIE_SECURE: 'true' }).COOKIE_SECURE).toBe(true);
    expect(() => parseConfig({ ...ok, COOKIE_SECURE: 'yes' })).toThrow(/COOKIE_SECURE/);
    expect(parseConfig({ ...ok, ALLOWED_HOSTS: 'a.example, b.example ,' }).ALLOWED_HOSTS).toEqual(['a.example', 'b.example']);
  });
  it('defaults ARR_MCP_TIMEOUT_MS to 30000 and bounds it', () => {
    expect(parseConfig(ok).ARR_MCP_TIMEOUT_MS).toBe(30000);
    expect(parseConfig({ ...ok, ARR_MCP_TIMEOUT_MS: '5000' }).ARR_MCP_TIMEOUT_MS).toBe(5000);
    expect(() => parseConfig({ ...ok, ARR_MCP_TIMEOUT_MS: '10' })).toThrow(/ARR_MCP_TIMEOUT_MS/);
    expect(() => parseConfig({ ...ok, ARR_MCP_TIMEOUT_MS: '999999' })).toThrow(/ARR_MCP_TIMEOUT_MS/);
  });
  it('takes the Access service token as both values or neither', () => {
    expect(parseConfig(ok).ARR_MCP_ACCESS_CLIENT_ID).toBeUndefined();
    const both = parseConfig({ ...ok, ARR_MCP_ACCESS_CLIENT_ID: 'id.access', ARR_MCP_ACCESS_CLIENT_SECRET: 's3cret-value' });
    expect(both.ARR_MCP_ACCESS_CLIENT_ID).toBe('id.access');
    const idOnly = () => parseConfig({ ...ok, ARR_MCP_ACCESS_CLIENT_ID: 'id.access' });
    expect(idOnly).toThrow(/ARR_MCP_ACCESS_CLIENT_SECRET/);
    const secretOnly = () => parseConfig({ ...ok, ARR_MCP_ACCESS_CLIENT_SECRET: 'leaky-secret-value' });
    expect(secretOnly).toThrow(/ARR_MCP_ACCESS_CLIENT_ID/);
    expect(secretOnly).not.toThrow(/leaky-secret-value/);
  });
});
