import { describe, expect, it } from 'vitest';
import { credentialTag, verifyCredentials, type Credentials } from '../../src/core/auth/credentials.ts';
import { randomToken, sha256Hex, timingSafeEqual } from '../../src/core/auth/crypto.ts';
import { createSessionService } from '../../src/core/auth/session.ts';
import { GLOBAL_MAX, PER_IP_MAX, throttleDecision, throttleKey } from '../../src/core/auth/throttle.ts';
import { MAX_SESSIONS } from '../../src/core/store/types.ts';
import { MemoryLoginThrottle, MemorySessionStore } from '../../src/platform/node/memoryStore.ts';

const creds: Credentials = { username: 'walter', password: 'correct horse battery', tokenKey: 'arr-token' };

describe('verifyCredentials', () => {
  it('accepts only the exact pair', async () => {
    expect(await verifyCredentials(creds, 'walter', 'correct horse battery')).toBe(true);
    expect(await verifyCredentials(creds, 'walter', 'wrong')).toBe(false);
    expect(await verifyCredentials(creds, 'other', 'correct horse battery')).toBe(false);
    expect(await verifyCredentials(creds, '', '')).toBe(false);
  });
});

describe('crypto helpers', () => {
  it('timingSafeEqual', () => {
    expect(timingSafeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(true);
    expect(timingSafeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 3]))).toBe(false);
    expect(timingSafeEqual(new Uint8Array([1]), new Uint8Array([1, 2]))).toBe(false);
  });
  it('randomToken is 256 bits of url-safe base64 and unique', () => {
    const a = randomToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken()).not.toBe(a);
  });
});

describe('credentialTag', () => {
  it('changes with username, password or token', async () => {
    const base = await credentialTag(creds);
    expect(await credentialTag({ ...creds, password: 'another long password' })).not.toBe(base);
    expect(await credentialTag({ ...creds, username: 'x' })).not.toBe(base);
    expect(await credentialTag({ ...creds, tokenKey: 'other' })).not.toBe(base);
    expect(await credentialTag(creds)).toBe(base);
  });
});

describe('sessions', () => {
  const T0 = 1_000_000;
  it('stores only the hash of the id', async () => {
    const store = new MemorySessionStore();
    const svc = createSessionService(store, 'tag', 30);
    const { id } = await svc.create(T0);
    expect(await store.get(id)).toBeUndefined();
    expect(await store.get(await sha256Hex(id))).toBeDefined();
  });
  it('validates, expires absolutely, and logs out on the server', async () => {
    const svc = createSessionService(new MemorySessionStore(), 'tag', 1);
    const { id, maxAgeSeconds } = await svc.create(T0);
    expect(maxAgeSeconds).toBe(86_400);
    expect(await svc.validate(id, T0 + 1000)).toBe(true);
    expect(await svc.validate(id, T0 + 86_400_000)).toBe(false);
    const again = await svc.create(T0);
    await svc.destroy(again.id);
    expect(await svc.validate(again.id, T0)).toBe(false);
  });
  it('rejects forged, empty and oversized ids', async () => {
    const svc = createSessionService(new MemorySessionStore(), 'tag', 1);
    expect(await svc.validate('forged', T0)).toBe(false);
    expect(await svc.validate(undefined, T0)).toBe(false);
    expect(await svc.validate('x'.repeat(500), T0)).toBe(false);
  });
  it('rejects sessions created under different credentials', async () => {
    const store = new MemorySessionStore();
    const { id } = await createSessionService(store, 'old-tag', 30).create(T0);
    expect(await createSessionService(store, 'new-tag', 30).validate(id, T0)).toBe(false);
  });
  it(`keeps at most ${MAX_SESSIONS} sessions, evicting the oldest`, async () => {
    const store = new MemorySessionStore();
    const svc = createSessionService(store, 'tag', 30);
    const first = await svc.create(T0);
    for (let i = 1; i <= MAX_SESSIONS; i++) await svc.create(T0 + i);
    expect(await svc.validate(first.id, T0 + 100)).toBe(false);
    const last = await svc.create(T0 + 1000);
    expect(await svc.validate(last.id, T0 + 1001)).toBe(true);
  });
});

describe('throttle', () => {
  const T0 = 10_000_000;
  it('blocks the 6th attempt from one IP and reports when it lifts', () => {
    const times = Array.from({ length: PER_IP_MAX }, (_, i) => T0 + i * 1000);
    expect(throttleDecision(times.slice(0, 4), times.slice(0, 4), T0 + 5000)).toEqual({ allowed: true });
    const v = throttleDecision(times, times, T0 + 5000);
    expect(v).toEqual({ allowed: false, retryAfter: 15 * 60 - 5 });
  });
  it('lets the IP back in after 15 minutes', () => {
    const times = Array.from({ length: PER_IP_MAX }, () => T0);
    expect(throttleDecision(times, times, T0 + 15 * 60_000)).toEqual({ allowed: true });
  });
  it('caps global failures at 30 a minute regardless of IP', () => {
    const all = Array.from({ length: GLOBAL_MAX }, () => T0);
    expect(throttleDecision([], all, T0 + 1000)).toEqual({ allowed: false, retryAfter: 59 });
    expect(throttleDecision([], all, T0 + 60_000)).toEqual({ allowed: true });
  });
  it('memory implementation reserves atomically, so a concurrent burst cannot exceed the limit', async () => {
    const t = new MemoryLoginThrottle();
    const results = await Promise.all(Array.from({ length: 20 }, () => t.attempt('1.1.1.1', T0)));
    expect(results.filter((r) => r.allowed)).toHaveLength(PER_IP_MAX);
    expect((await t.attempt('2.2.2.2', T0 + 10)).allowed).toBe(true);
    expect((await t.attempt('1.1.1.1', T0 + 16 * 60_000)).allowed).toBe(true);
  });
  it('release gives the slot back after a successful login', async () => {
    const t = new MemoryLoginThrottle();
    for (let i = 0; i < 20; i++) {
      expect((await t.attempt('1.1.1.1', T0)).allowed).toBe(true);
      await t.release('1.1.1.1', T0);
    }
  });
});

describe('throttleKey', () => {
  it('leaves IPv4 alone and unwraps IPv4-mapped IPv6', () => {
    expect(throttleKey('203.0.113.7')).toBe('203.0.113.7');
    expect(throttleKey('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(throttleKey('::ffff:cb00:7107')).toBe('203.0.113.7'); // hex form of the same address
    expect(throttleKey('::FFFF:CB00:7107')).toBe('203.0.113.7');
  });
  it('collapses an IPv6 address to its /64', () => {
    const a = throttleKey('2001:db8:1:2:aaaa:bbbb:cccc:dddd');
    expect(a).toBe('2001:db8:1:2::/64');
    expect(throttleKey('2001:DB8:1:2::1')).toBe(a);
    expect(throttleKey('2001:db8:1:3::1')).not.toBe(a);
    expect(throttleKey('::1')).toBe('0:0:0:0::/64');
  });
  it('passes through anything unrecognised', () => {
    expect(throttleKey('unknown')).toBe('unknown');
  });
});
