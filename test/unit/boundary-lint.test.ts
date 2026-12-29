import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const eslint = new ESLint();
const lint = async (code: string, filePath: string) =>
  (await eslint.lintText(code, { filePath }))[0]!.messages.map((m) => m.ruleId);

describe('import boundary', () => {
  it.each(['src/core/x.ts', 'src/shared/x.ts'])('rejects node:* in %s', async (p) => {
    expect(await lint("import { readFileSync } from 'node:fs';\nexport { readFileSync };", p))
      .toContain('@typescript-eslint/no-restricted-imports');
  });
  it('rejects cloudflare:* and the node server in core', async () => {
    const rules = await lint("import 'cloudflare:workers';\nimport '@hono/node-server';", 'src/core/x.ts');
    expect(rules.filter((r) => r === '@typescript-eslint/no-restricted-imports')).toHaveLength(2);
  });
  it('rejects process in core', async () => {
    expect(await lint('export const e = process.env;', 'src/core/x.ts')).toContain('no-restricted-globals');
  });
  it('allows them in platform code', async () => {
    expect(await lint("import 'node:fs';\nexport const e = process.env;", 'src/platform/node/x.ts')).toEqual([]);
  });
});
