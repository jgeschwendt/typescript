import { defineConfig } from './index.js';

export default defineConfig({
  ignorePatterns: ['**/*.d.ts'],
  overrides: [
    {
      files: ['plugins/*.js'],
      rules: {
        // jsPlugins load a plugin module's default export
        'import/no-default-export': 'off',
        // imported for its resolve-hook side effect
        'import/no-unassigned-import': ['error', { allow: ['**/typescript6.js'] }],
        // a visitor's keys are the ESTree node types it handles
        'names/case': ['error', { allow: ['Program', String.raw`TS\w+`, 'VariableDeclarator'] }],

        'unicorn-js/no-top-level-side-effects': 'off',
      },
    },
    {
      files: ['plugins/host.js'],
      // `jsdoc` is ESLint's getJSDocComment, kept diffable; its contract returns null;
      // consumers load this on Node 22, which ESLint and unicorn admit, with no Error.isError (verified 2026-10-20 · 22.23.3 probe)
      rules: {
        'max-statements': 'off',
        'unicorn/no-null': 'off',

        'unicorn-js/prefer-error-is-error': 'off',
      },
    },
    {
      files: ['plugins/typescript6.js'],
      // Node's CommonJS resolver hook, the only one Bun routes through, called with Module as `this`
      rules: {
        'names/case': ['error', { allow: ['Module', '_resolveFilename'] }],
        'unicorn-js/no-this-outside-of-class': 'off',
      },
    },
    {
      files: ['index.js'],
      // defineConfig records into enabled.js's set what the hosts list to oxlint, and walks up from its caller as a program does from its file
      rules: {
        'import-js/no-internal-modules': [
          'error',
          { allow: ['**/plugins/{ancestors,enabled}.js'] },
        ],
      },
    },
    {
      files: ['__tests__/{_helpers,define-config.test}.js'],
      // the two files that import the module under test, ../index.js
      rules: { 'import/no-relative-parent-imports': 'off' },
    },
    {
      files: ['__tests__/*.js'],
      // string arrays: the default code-unit order is the snapshot's order
      rules: { 'unicorn-js/require-array-sort-compare': 'off' },
    },
  ],
  rules: {
    // house comment style (jgeschwendt/claude rules/comments.md): one-line docblocks
    'unicorn-js/single-line-block-comment-style': ['error', 'single-line'],
  },
});
