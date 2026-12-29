import tseslint from 'typescript-eslint';

const banned = [
  { group: ['node:*', 'cloudflare:*', '@hono/node-server', '@hono/node-server/*'],
    message: 'src/core and src/shared must stay platform-neutral.' },
];

export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**', '.wrangler/**'] },
  ...tseslint.configs.recommended,
  { rules: { '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }] } },
  {
    files: ['src/core/**/*.ts', 'src/shared/**/*.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': ['error', { patterns: banned }],
      'no-restricted-globals': ['error', { name: 'process', message: 'No process in platform-neutral code.' }],
      'no-restricted-properties': ['error', { object: 'globalThis', property: 'process', message: 'No process in platform-neutral code.' }],
    },
  },
);
