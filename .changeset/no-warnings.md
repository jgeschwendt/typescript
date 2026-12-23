---
'@jlg/oxlint': patch
---

`@jlg/oxlint`: no rule warns any more. Breaking: oxlint's nursery category (`no-undef`, `no-useless-assignment`, `import/named`, `typescript/no-unnecessary-condition`, `typescript/prefer-optional-chain` and the rest) and `typescript/prefer-readonly-parameter-types` now run at error, so a consumer's existing warnings fail its lint. Fix each one or turn its rule off with a reason; a plain JavaScript file that reads browser globals needs `env: { browser: true }`.
