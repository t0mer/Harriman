import { expect, it } from 'vitest';

/** Same assertions run against every platform. */
export function healthzSuite(call: (path: string, init?: RequestInit) => Promise<Response>): void {
  it('GET /healthz answers ok and nothing else', async () => {
    const res = await call('/healthz');
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('ok');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });
  it('POST /healthz is not served', async () => {
    const res = await call('/healthz', { method: 'POST' });
    expect(res.status).toBe(404);
  });
}
