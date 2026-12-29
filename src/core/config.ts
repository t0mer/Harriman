import { z } from 'zod';

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');
const list = z.string().transform((v) => v.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));

const schema = z.object({
  ARR_MCP_URL: z.url({ protocol: /^https?$/ }),
  ARR_MCP_TOKEN: z.string().min(1),
  HARRIMAN_USERNAME: z.string().min(1).max(64),
  HARRIMAN_PASSWORD: z.string().min(12),
  SESSION_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  COOKIE_SECURE: bool.default(false),
  ALLOWED_HOSTS: list.default([]),
  DEFAULT_THEME: z.enum(['light', 'dark', 'system']).default('system'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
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
