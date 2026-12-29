import { hmac, hmacHex, timingSafeEqual } from './crypto.ts';

export type Credentials = { username: string; password: string; tokenKey: string };

/**
 * Compare supplied credentials with the configured ones.
 * Both fields are always compared (no short-circuit), so the result and timing
 * do not reveal which one was wrong. Comparison is on HMAC digests.
 */
export async function verifyCredentials(expected: Credentials, username: string, password: string): Promise<boolean> {
  // Per-call random key: digests cannot be precomputed and lengths are always equal.
  const key = crypto.getRandomValues(new Uint8Array(32));
  const [eu, ep, su, sp] = await Promise.all([
    hmac(key, expected.username),
    hmac(key, expected.password),
    hmac(key, username),
    hmac(key, password),
  ]);
  const userOk = timingSafeEqual(eu, su);
  const passOk = timingSafeEqual(ep, sp);
  return userOk && passOk;
}

/** Tag stored with each session; changes whenever username, password or token change. */
export function credentialTag(c: Credentials): Promise<string> {
  return hmacHex(c.tokenKey, `${c.username}\0${c.password}`);
}
