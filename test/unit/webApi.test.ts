import { afterEach, describe, expect, it, vi } from 'vitest';
import { logout } from '../../web/src/api.ts';

const stub = (impl: () => Promise<Response>) => vi.stubGlobal('fetch', vi.fn(impl));
afterEach(() => vi.unstubAllGlobals());

describe('logout', () => {
  it('is true when the server ended the session (204) or it was already gone (401)', async () => {
    stub(() => Promise.resolve(new Response(null, { status: 204 })));
    expect(await logout()).toBe(true);
    stub(() => Promise.resolve(new Response('{}', { status: 401 })));
    expect(await logout()).toBe(true);
  });
  it('is false when the server refused, so the UI does not pretend to be signed out', async () => {
    stub(() => Promise.resolve(new Response('{}', { status: 403 })));
    expect(await logout()).toBe(false);
  });
  it('is false on a network error instead of throwing', async () => {
    stub(() => Promise.reject(new TypeError('network')));
    expect(await logout()).toBe(false);
  });
});
