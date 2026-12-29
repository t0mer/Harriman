/** Secrets that may be supplied as <NAME>_FILE (Docker/Kubernetes secrets). */
const SECRETS = ['ARR_MCP_TOKEN', 'HARRIMAN_PASSWORD', 'ARR_MCP_ACCESS_CLIENT_ID', 'ARR_MCP_ACCESS_CLIENT_SECRET'] as const;

/**
 * Resolve <NAME>_FILE variables into <NAME>. Setting both forms is an error.
 * Messages name variables only, never values or file contents.
 */
export function resolveEnv(
  env: Record<string, string | undefined>,
  readFile: (path: string) => string,
): Record<string, string | undefined> {
  const out = { ...env };
  for (const name of SECRETS) {
    const fileVar = `${name}_FILE`;
    const path = out[fileVar];
    delete out[fileVar];
    if (!path) continue;
    if (out[name]) throw new Error(`Set either ${name} or ${fileVar}, not both`);
    try {
      out[name] = readFile(path).replace(/\r?\n$/, '');
    } catch {
      throw new Error(`Cannot read the file named by ${fileVar}`);
    }
  }
  return out;
}
