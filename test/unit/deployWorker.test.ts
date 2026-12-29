import { describe, expect, it } from 'vitest';
import { planDeploy } from '../../scripts/deploy-worker.ts';

const base = { name: 'harriman', routes: [{ pattern: 'harriman.example.com', custom_domain: true }] };
const full = {
  CLOUDFLARE_API_TOKEN: 'cf-token', CLOUDFLARE_ACCOUNT_ID: 'acct', HARRIMAN_DOMAIN: 'Dash.Example.org',
  ARR_MCP_URL: 'https://arr.example.org/mcp', ARR_MCP_TOKEN: 'tok', HARRIMAN_USERNAME: 'walter', HARRIMAN_PASSWORD: 'a long enough password',
};

describe('planDeploy', () => {
  it('uploads the four settings, never the Cloudflare credentials, and sets the domain route', () => {
    const p = planDeploy(full, base);
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.uploaded).toEqual(['ARR_MCP_URL', 'ARR_MCP_TOKEN', 'HARRIMAN_USERNAME', 'HARRIMAN_PASSWORD']);
    expect(Object.keys(p.secrets)).not.toContain('CLOUDFLARE_API_TOKEN');
    expect(p.config).toMatchObject({ name: 'harriman', routes: [{ pattern: 'dash.example.org', custom_domain: true }] });
  });
  it('also uploads the optional Access settings when they exist, and trims blanks', () => {
    const p = planDeploy({ ...full, ARR_MCP_ACCESS_CLIENT_ID: ' id ', ARR_MCP_ACCESS_CLIENT_SECRET: 's', ACCESS_TEAM_DOMAIN: '', ACCESS_AUD: '  ' }, base);
    expect(p.ok && p.uploaded).toEqual(['ARR_MCP_URL', 'ARR_MCP_TOKEN', 'HARRIMAN_USERNAME', 'HARRIMAN_PASSWORD', 'ARR_MCP_ACCESS_CLIENT_ID', 'ARR_MCP_ACCESS_CLIENT_SECRET']);
    expect(p.ok && p.secrets['ARR_MCP_ACCESS_CLIENT_ID']).toBe('id');
  });
  it('names every missing required variable and never prints a value', () => {
    const p = planDeploy({ HARRIMAN_PASSWORD: 'short' }, base);
    expect(p.ok).toBe(false);
    if (p.ok) return;
    const text = p.problems.join('\n');
    for (const k of ['ARR_MCP_URL', 'ARR_MCP_TOKEN', 'HARRIMAN_USERNAME', 'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'HARRIMAN_DOMAIN']) expect(text).toContain(k);
    expect(text).toContain('at least 12');
    expect(text).not.toContain('short');
  });
  it.each([
    [{ ARR_MCP_ACCESS_CLIENT_ID: 'x' }, 'ARR_MCP_ACCESS_CLIENT_SECRET'],
    [{ ACCESS_AUD: 'x' }, 'ACCESS_TEAM_DOMAIN'],
    [{ HARRIMAN_DOMAIN: 'https://x.example.org/' }, 'plain hostname'],
    [{ HARRIMAN_DOMAIN: 'x.example.org/path' }, 'plain hostname'],
    [{ ARR_MCP_URL: 'ftp://x' }, 'http://'],
  ])('rejects %j', (over, msg) => {
    const p = planDeploy({ ...full, ...over }, base);
    expect(p.ok).toBe(false);
    expect(!p.ok && p.problems.join()).toContain(msg);
  });
});
