import { builtinModules } from 'node:module';
import tseslint from 'typescript-eslint';

const banned = [
  { group: ['node:*', 'cloudflare:*', '@hono/node-server', '@hono/node-server/*', ...builtinModules.filter((m) => !m.startsWith('_')).flatMap((m) => [m, `${m}/*`])],
    message: 'src/core and src/shared must stay platform-neutral.' },
];

export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**', '.wrangler/**'] },
  ...tseslint.configs.recommended,
  { rules: { '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }] } },
  {
    files: ['web/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']", message: 'Service text is attacker-controllable: render it as React text only.' },
      ],
    },
  },
  {
    files: ['src/core/**/*.ts', 'src/shared/**/*.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': ['error', { patterns: banned }],
      'no-restricted-syntax': [
        'error',
        { selector: 'ImportExpression', message: 'No dynamic import() in platform-neutral code.' },
        { selector: "CallExpression[callee.name='require']", message: 'No require() in platform-neutral code.' },
      ],
      'no-restricted-globals': ['error', { name: 'process', message: 'No process in platform-neutral code.' }],
      'no-restricted-properties': ['error', { object: 'globalThis', property: 'process', message: 'No process in platform-neutral code.' }],
    },
  },
);
