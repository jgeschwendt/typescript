---
'@jlg/oxlint': patch
---

`@jlg/oxlint`: runs on oxlint 1.97, typescript-eslint 8.75 and ESLint 10.17. No rule changes: none of the new native rules duplicates a wrapped `-js` rule. Since oxlint 1.96, `max-statements` with `ignoreTopLevelFunctions` checks every top-level function in a file that has more than one, as ESLint does, so consumers may see new reports.
