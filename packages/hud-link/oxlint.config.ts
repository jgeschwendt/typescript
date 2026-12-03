import { defineConfig } from '@jlg/oxlint';

export default defineConfig({
  env: { browser: true },
  ignorePatterns: ['dist/**'],
  overrides: [
    // the global tag map is augmented only by an interface: a type alias cannot merge
    { files: ['src/link.ts'], rules: { 'typescript/consistent-type-definitions': 'off' } },
    {
      files: ['src/*.test.ts'],
      rules: {
        // a test's expected values are its spec, written out
        'no-magic-numbers': 'off',
        // a test's lookups are known to hit
        'typescript/no-non-null-assertion': 'off',
        // the platform's own APIs take null: a history state, an empty response body
        'unicorn/no-null': 'off',
      },
    },
  ],
  rules: {
    // DOM nodes are mutable by nature: no Element type is deeply readonly
    'typescript/prefer-readonly-parameter-types': 'off',
  },
});
