import { describe, expect, it } from 'vitest';
import { worker } from '../worker/worker.ts';

const url = 'https://harriman.test';

describe('workerd with invalid configuration', () => {
  it('keeps liveness up', async () => {
    const res = await worker.fetch(new Request(`${url}/healthz`));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('ok');
  });
  it('answers 503 on every API route, login included, and never sets a cookie', async () => {
    for (const [method, path] of [['GET', '/api/meta'], ['POST', '/api/login'], ['POST', '/api/logout'], ['GET', '/api/anything']] as const) {
      const res = await worker.fetch(new Request(`${url}${path}`, {
        method,
        headers: { origin: url, 'content-type': 'application/json' },
        body: method === 'POST' ? JSON.stringify({ username: 'walter', password: 'tooshort' }) : undefined,
      }));
      expect(res.status, `${method} ${path}`).toBe(503);
      expect(res.headers.get('set-cookie')).toBeNull();
      const text = await res.text();
      expect(text).not.toMatch(/tooshort|arr-token-for-tests/);
      expect(res.headers.get('content-security-policy')).toContain("default-src 'self'");
    }
  });
});
