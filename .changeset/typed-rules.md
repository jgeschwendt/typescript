---
'@jlg/oxlint': patch
---

`@jlg/oxlint`: rules that need types and that oxlint does not have yet run on TypeScript files, through the base's own TypeScript 6: `typescript-js/no-misleading-return-type`, `no-unnecessary-type-annotations`, `no-unsafe-never`, `no-unsafe-operand`, `no-unused-destructure-type-properties`, `prefer-at` (in place of `unicorn/prefer-at`) and `restrict-comparison-operands`, and `unicorn-js/no-non-function-verb-prefix` and `prefer-map-get`. Linting takes longer for it; each goes back to oxlint once it ships there.
