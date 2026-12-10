import { defineConfig } from '@jlg/oxlint';

export default defineConfig({
  // the server's tests load pages into happy-dom
  env: { browser: true },
  ignorePatterns: ['dist/**'],
  overrides: [
    // the package entry is a re-export list by design
    { files: ['src/index.ts'], rules: { 'unicorn-js/no-barrel-files': 'off' } },
    // the review server: a port, HTTP statuses, an id prefix, and the printed URL it listens on
    { files: ['src/serve.ts'], rules: { 'no-console': 'off', 'no-magic-numbers': 'off' } },
    // a test's geometry is literal pixels and percentages; its lookups are known to hit
    {
      files: ['src/*.test.ts'],
      rules: { 'no-magic-numbers': 'off', 'typescript/no-non-null-assertion': 'off' },
    },
  ],
  rules: {
    // an older store's point is x and y
    'id-length': ['error', { checkGeneric: false, exceptions: ['x', 'y'] }],
    // the store and its threads are mutable by nature: the machine moves a thread in place
    'typescript/prefer-readonly-parameter-types': 'off',
    // the predicates are named by what they check: stale, finite, words
    'unicorn-js/consistent-boolean-name': 'off',
  },
});
