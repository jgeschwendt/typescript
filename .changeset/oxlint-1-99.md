---
'@jlg/oxlint': patch
---

`@jlg/oxlint`: runs on oxlint 1.99, oxlint-tsgolint 7.1, typescript-eslint 8.77, ESLint 10.17 and eslint-plugin-unicorn 81. Six new unicorn rules run at error: `unicorn-js/no-adjacent-block-comments`, `no-caught-error-message-rewrite`, `no-magic-escape-sequences`, `no-two-element-array-literal-loop`, `prefer-named-character-references` and `prefer-string-coercion`. Consumers may also see new reports from existing rules: `unicorn-js/no-manually-wrapped-comments` catches more wraps, native `no-unused-private-class-members` covers TypeScript `private` members since oxlint 1.98, and since 1.96 `max-statements` with `ignoreTopLevelFunctions` checks every top-level function in a file that has more than one, as ESLint does.
