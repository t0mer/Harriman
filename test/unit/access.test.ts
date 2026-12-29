import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair, type JWK, type JWTVerifyGetKey } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import { createAccessVerifier } from '../../src/core/auth/access.ts';
import { parseConfig } from '../../src/core/config.ts';
import { ORIGIN, TEST_PASS, TEST_USER } from '../shared/auth.ts';
import { makeApp } from './testApp.ts';

const TEAM = 'https://acme.cloudflareaccess.com';
const AUD = 'aud-tag-1234';
let keys: JWTVerifyGetKey;
let sign: (claims?: { iss?: string; aud?: string; exp?: string | number; nbf?: string | number; alg?: string }, key?: CryptoKey) => Promise<string>;
let otherKey: CryptoKey;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256', { extractable: true });
  const jwk: JWK = { ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  keys = createLocalJWKSet({ keys: [jwk] });
  otherKey = (await generateKeyPair('RS256')).privateKey;
  sign = (c = {}, key = pair.privateKey) => {
    const jwt = new SignJWT({}).setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuer(c.iss ?? TEAM).setAudience(c.aud ?? AUD).setIssuedAt();
    if (c.nbf !== undefined) jwt.setNotBefore(c.nbf);
    return jwt.setExpirationTime(c.exp ?? '10m').sign(key);
  };
});

const verifier = () => createAccessVerifier({ teamDomain: TEAM, aud: AUD, keys });

describe('Cloudflare Access assertion', () => {
  it('accepts a valid token', async () => expect(await verifier().verify(await sign())).toBe(true));
  it.each([undefined, '', 'not.a.jwt', 'Bearer abc'])('rejects a missing or malformed header (%s)', async (h) => {
    expect(await verifier().verify(h)).toBe(false);
  });
  it('rejects an expired token', async () => expect(await verifier().verify(await sign({ exp: Math.floor(Date.now() / 1000) - 120 }))).toBe(false));
  it('rejects a token that is not valid yet', async () => expect(await verifier().verify(await sign({ nbf: Math.floor(Date.now() / 1000) + 3600 }))).toBe(false));
  it('rejects the wrong audience', async () => expect(await verifier().verify(await sign({ aud: 'someone-else' }))).toBe(false));
  it('rejects the wrong issuer', async () => expect(await verifier().verify(await sign({ iss: 'https://evil.cloudflareaccess.com' }))).toBe(false));
  it('rejects a token signed by a different key', async () => expect(await verifier().verify(await sign({}, otherKey))).toBe(false));
  it('rejects HS256 and unsigned tokens (the algorithm is pinned to RS256)', async () => {
    const hs = await new SignJWT({}).setProtectedHeader({ alg: 'HS256', kid: 'k1' }).setIssuer(TEAM).setAudience(AUD).setExpirationTime('10m').sign(new TextEncoder().encode('x'.repeat(32)));
    expect(await verifier().verify(hs)).toBe(false);
    const none = `${btoa(JSON.stringify({ alg: 'none' })).replace(/=/g, '')}.${btoa(JSON.stringify({ iss: TEAM, aud: AUD, exp: 9e9 })).replace(/=/g, '')}.`;
    expect(await verifier().verify(none)).toBe(false);
  });
  it('fails closed when the signing keys cannot be fetched', async () => {
    const broken = createAccessVerifier({ teamDomain: TEAM, aud: AUD, keys: () => Promise.reject(new Error('network down')) });
    expect(await broken.verify(await sign())).toBe(false);
  });
});

describe('Access configuration', () => {
  const base = { ARR_MCP_URL: 'http://a:1/mcp', ARR_MCP_TOKEN: 't', HARRIMAN_USERNAME: 'u', HARRIMAN_PASSWORD: 'correct horse battery' };
  it('is optional', () => expect(parseConfig(base)).not.toHaveProperty('ACCESS_AUD'));
  it('needs both values or neither', () => {
    expect(() => parseConfig({ ...base, ACCESS_TEAM_DOMAIN: TEAM })).toThrow(/ACCESS_AUD/);
    expect(() => parseConfig({ ...base, ACCESS_AUD: AUD })).toThrow(/ACCESS_TEAM_DOMAIN/);
    expect(parseConfig({ ...base, ACCESS_TEAM_DOMAIN: `${TEAM}/`, ACCESS_AUD: AUD }).ACCESS_TEAM_DOMAIN).toBe(TEAM); // trailing slash tolerated
  });
  it.each(['http://acme.cloudflareaccess.com', 'https://evil.example', 'https://cloudflareaccess.com.evil.example', 'https://acme.cloudflareaccess.com:8443', 'https://u:p@acme.cloudflareaccess.com', 'acme'])('refuses %s as a team domain (the keys are fetched from it)', (d) => {
    expect(() => parseConfig({ ...base, ACCESS_TEAM_DOMAIN: d, ACCESS_AUD: AUD })).toThrow(/ACCESS_TEAM_DOMAIN/);
  });
});

describe('the app with the Access layer on', () => {
  const env = { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD };
  const login = (app: ReturnType<typeof makeApp>['app'], headers: Record<string, string> = {}) =>
    app.request(`${ORIGIN}/api/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-test-ip': '198.51.100.7', ...headers },
      body: JSON.stringify({ username: TEST_USER, password: TEST_PASS }),
    });

  it('every /api route, login included, is refused without a valid assertion', async () => {
    const { app } = makeApp({ env, access: verifier() });
    expect((await login(app)).status).toBe(403);
    for (const p of ['/api/meta', '/api/panels/health', '/api/library', '/api/details/radarr/1', '/api/nope']) {
      const res = await app.request(`${ORIGIN}${p}`);
      expect(res.status, p).toBe(403);
      expect(await res.json()).toEqual({ error: 'access_required' });
    }
    expect((await app.request(`${ORIGIN}/api/logout`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' } })).status).toBe(403);
  });
  it('a forged or expired assertion is not enough', async () => {
    const { app } = makeApp({ env, access: verifier() });
    expect((await login(app, { 'cf-access-jwt-assertion': 'forged.token.here' })).status).toBe(403);
    expect((await login(app, { 'cf-access-jwt-assertion': await sign({ exp: Math.floor(Date.now() / 1000) - 120 }) })).status).toBe(403);
  });
  it('the assertion does not replace the login: a valid one still needs a session', async () => {
    const { app } = makeApp({ env, access: verifier() });
    const a = { 'cf-access-jwt-assertion': await sign() };
    expect((await app.request(`${ORIGIN}/api/meta`, { headers: a })).status).toBe(401);
    const res = await login(app, a);
    expect(res.status).toBe(204);
    const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0] as string;
    expect((await app.request(`${ORIGIN}/api/meta`, { headers: { ...a, cookie } })).status).toBe(200);
    expect((await app.request(`${ORIGIN}/api/meta`, { headers: { cookie } })).status).toBe(403); // the session alone is not enough either
  });
  it('/healthz and the app shell stay reachable, they hold no data', async () => {
    const { app } = makeApp({ env, access: verifier() });
    expect((await app.request(`${ORIGIN}/healthz`)).status).toBe(200);
  });
  it('sets the security headers on the refusal too', async () => {
    const { app } = makeApp({ env, access: verifier() });
    const res = await app.request(`${ORIGIN}/api/meta`);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });
});
