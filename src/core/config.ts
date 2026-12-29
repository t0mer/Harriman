import { z } from 'zod';

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');
const list = z.string().transform((v) => v.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));

const schema = z
  .object({
    ARR_MCP_URL: z.url({ protocol: /^https?$/ }),
    ARR_MCP_TOKEN: z.string().min(1),
    ARR_MCP_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(30_000),
    ARR_MCP_ACCESS_CLIENT_ID: z.string().min(1).optional(),
    ARR_MCP_ACCESS_CLIENT_SECRET: z.string().min(1).optional(),
    // Optional second layer. The team domain is where signing keys are fetched from, so it must be
    // exactly https://<team>.cloudflareaccess.com and nothing else.
    ACCESS_TEAM_DOMAIN: z
      .string()
      .transform((v) => v.replace(/\/$/, ''))
      .refine((v) => /^https:\/\/[a-z0-9][a-z0-9-]*\.cloudflareaccess\.com$/i.test(v), 'must be https://<team>.cloudflareaccess.com')
      .optional(),
    ACCESS_AUD: z.string().min(1).optional(),
    HARRIMAN_USERNAME: z.string().min(1).max(64),
    HARRIMAN_PASSWORD: z.string().min(12),
    SESSION_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    COOKIE_SECURE: bool.default(false),
    ALLOWED_HOSTS: list.default([]),
    DEFAULT_THEME: z.enum(['light', 'dark', 'system']).default('system'),
    PORT: z.coerce.number().int().min(1).max(65535).default(8080),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  })
  .superRefine((c, ctx) => {
    // The Access service token is two values: both or neither.
    const hasId = c.ARR_MCP_ACCESS_CLIENT_ID !== undefined;
    const hasSecret = c.ARR_MCP_ACCESS_CLIENT_SECRET !== undefined;
    if (hasId !== hasSecret) {
      ctx.addIssue({ code: 'custom', path: [hasId ? 'ARR_MCP_ACCESS_CLIENT_SECRET' : 'ARR_MCP_ACCESS_CLIENT_ID'], message: 'required with its pair' });
    }
    // Cloudflare Access is two values too: both or neither.
    const hasTeam = c.ACCESS_TEAM_DOMAIN !== undefined;
    if (hasTeam !== (c.ACCESS_AUD !== undefined)) {
      ctx.addIssue({ code: 'custom', path: [hasTeam ? 'ACCESS_AUD' : 'ACCESS_TEAM_DOMAIN'], message: 'required with its pair' });
    }
  });

export type Config = z.infer<typeof schema>;

/** Parse configuration once at startup. Errors name the variable, never its value. */
export function parseConfig(env: Record<string, string | undefined>): Config {
  const result = schema.safeParse(env);
  if (!result.success) {
    const names = [...new Set(result.error.issues.map((i) => String(i.path[0] ?? '?')))];
    throw new Error(`Invalid configuration: ${names.join(', ')}`);
  }
  return result.data;
}
