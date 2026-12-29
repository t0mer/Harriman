import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { beforeAll, describe, expect, it } from 'vitest';
import { SECURITY_HEADERS } from '../../src/core/security.ts';

const out = mkdtempSync(join(tmpdir(), 'harriman-web-'));
const read = (p: string) => readFileSync(join(out, p), 'utf8');
const walk = (d: string): string[] =>
  readdirSync(join(out, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));

beforeAll(async () => {
  await build({ configFile: 'web/vite.config.ts', logLevel: 'silent', build: { outDir: out, emptyOutDir: true } });
}, 60_000);

describe('built app shell', () => {
  it('has no inline scripts, inline styles or event-handler attributes (CSP: self only)', () => {
    const html = read('index.html');
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/i);
    expect(html).not.toMatch(/<style/i);
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
    expect(html).not.toMatch(/style\s*=/i);
    for (const [, url] of html.matchAll(/(?:src|href)="([^"]+)"/g)) expect(url).toMatch(/^\/(assets\/|favicon\.svg$)/);
  });
  it('carries no server data, secrets or configuration', () => {
    const everything = walk('.').map((f) => read(f)).join('\n');
    for (const needle of ['arr-token', 'correct horse', 'HARRIMAN_PASSWORD', 'ARR_MCP', 'arr-mcp']) {
      expect(everything).not.toContain(needle);
    }
  });
  it('stays within the 200 KB gzipped JavaScript budget', async () => {
    const { gzipSync } = await import('node:zlib');
    const total = walk('assets').filter((f) => f.endsWith('.js')).reduce((n, f) => n + gzipSync(readFileSync(join(out, f))).length, 0);
    expect(total).toBeLessThan(200 * 1024);
  });
  it('ships _headers identical to the core security headers (Worker assets bypass Hono)', () => {
    const lines = read('_headers').trim().split('\n');
    expect(lines[0]).toBe('/*');
    const parsed = Object.fromEntries(lines.slice(1).map((l) => {
      const i = l.indexOf(':');
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
    }));
    expect(parsed).toEqual(SECURITY_HEADERS);
  });
});
