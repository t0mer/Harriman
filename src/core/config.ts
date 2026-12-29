import { z } from 'zod';

const schema = z.object({
  ARR_MCP_URL: z.url().optional(),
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
