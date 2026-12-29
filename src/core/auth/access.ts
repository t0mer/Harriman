import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

export type AccessVerifier = { verify(assertion: string | undefined): Promise<boolean> };

/**
 * Cloudflare Access as an optional second layer in front of the login. The header being present
 * proves nothing, so the assertion is verified: RS256 signature against the team's published keys,
 * plus issuer, audience and expiry. Any failure, including not being able to fetch the keys,
 * denies the request.
 */
export function createAccessVerifier(opts: { teamDomain: string; aud: string; keys?: JWTVerifyGetKey }): AccessVerifier {
  const keys = opts.keys ?? createRemoteJWKSet(new URL(`${opts.teamDomain}/cdn-cgi/access/certs`));
  return {
    async verify(assertion) {
      if (!assertion) return false;
      try {
        await jwtVerify(assertion, keys, { issuer: opts.teamDomain, audience: opts.aud, algorithms: ['RS256'] });
        return true;
      } catch {
        return false;
      }
    },
  };
}
