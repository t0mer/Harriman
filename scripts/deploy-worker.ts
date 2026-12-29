// Prepares a Cloudflare Worker deploy from the environment (the repository secrets, in CI):
// every Harriman setting that is present is uploaded as a Worker secret, and the custom domain is
// written into a generated copy of wrangler.jsonc. It prints variable NAMES only, never values.
import { readFileSync, writeFileSync } from 'node:fs';

export const REQUIRED = ['ARR_MCP_URL', 'ARR_MCP_TOKEN', 'HARRIMAN_USERNAME', 'HARRIMAN_PASSWORD'] as const;
export const OPTIONAL = ['ARR_MCP_ACCESS_CLIENT_ID', 'ARR_MCP_ACCESS_CLIENT_SECRET', 'ACCESS_TEAM_DOMAIN', 'ACCESS_AUD'] as const;
const PAIRS = [['ARR_MCP_ACCESS_CLIENT_ID', 'ARR_MCP_ACCESS_CLIENT_SECRET'], ['ACCESS_TEAM_DOMAIN', 'ACCESS_AUD']] as const;
const HOSTNAME = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export type Plan =
  | { ok: true; secrets: Record<string, string>; uploaded: string[]; config: Record<string, unknown> }
  | { ok: false; problems: string[] };

const get = (env: Record<string, string | undefined>, k: string): string | undefined => {
  const v = env[k]?.trim();
  return v ? v : undefined;
};

/** Which secrets to upload and what the Worker config should say. Pure, so it is unit tested. */
export function planDeploy(env: Record<string, string | undefined>, base: Record<string, unknown>): Plan {
  const problems: string[] = [];
  const secrets: Record<string, string> = {};
  for (const k of [...REQUIRED, ...OPTIONAL]) {
    const v = get(env, k);
    if (v !== undefined) secrets[k] = v;
  }
  for (const k of REQUIRED) if (secrets[k] === undefined) problems.push(`${k} is not set (add it as a repository secret)`);
  for (const [a, b] of PAIRS) if ((secrets[a] === undefined) !== (secrets[b] === undefined)) problems.push(`${a} and ${b} must be set together, or neither`);
  if (get(env, 'CLOUDFLARE_API_TOKEN') === undefined) problems.push('CLOUDFLARE_API_TOKEN is not set (add it as a repository secret)');
  if (get(env, 'CLOUDFLARE_ACCOUNT_ID') === undefined) problems.push('CLOUDFLARE_ACCOUNT_ID is not set (add it as a repository secret)');
  const domain = get(env, 'HARRIMAN_DOMAIN')?.toLowerCase();
  if (domain === undefined) problems.push('HARRIMAN_DOMAIN is not set (the hostname to serve Harriman on, as a repository variable or secret)');
  else if (!HOSTNAME.test(domain)) problems.push('HARRIMAN_DOMAIN must be a plain hostname such as harriman.example.com');
  if (secrets['HARRIMAN_PASSWORD'] !== undefined && secrets['HARRIMAN_PASSWORD'].length < 12) problems.push('HARRIMAN_PASSWORD must be at least 12 characters');
  if (secrets['ARR_MCP_URL'] !== undefined && !/^https?:\/\//.test(secrets['ARR_MCP_URL'])) problems.push('ARR_MCP_URL must start with http:// or https://');
  if (problems.length > 0 || domain === undefined) return { ok: false, problems };
  return { ok: true, secrets, uploaded: Object.keys(secrets), config: { ...base, routes: [{ pattern: domain, custom_domain: true }] } };
}

function main(): void {
  const base = JSON.parse(readFileSync('wrangler.jsonc', 'utf8')) as Record<string, unknown>;
  const plan = planDeploy(process.env, base);
  if (!plan.ok) {
    for (const p of plan.problems) console.error(`::error::${p}`);
    process.exit(1);
  }
  const secretsFile = process.argv[2];
  if (!secretsFile) throw new Error('usage: deploy-worker.ts <secrets-file>');
  writeFileSync(secretsFile, JSON.stringify(plan.secrets), { mode: 0o600 });
  writeFileSync('wrangler.deploy.json', `${JSON.stringify(plan.config, null, 2)}\n`);
  console.log(`Uploading ${plan.uploaded.length} Worker secrets: ${plan.uploaded.join(', ')}`);
}

if (process.argv[1]?.endsWith('deploy-worker.ts')) main();
