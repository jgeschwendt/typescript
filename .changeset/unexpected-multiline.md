---
'@jlg/oxlint': patch
---

`@jlg/oxlint`: native `no-unexpected-multiline` is on: a missing semicolon that turns the next line into a call, an index or a tagged template is an error. Lint before formatting: oxfmt joins the two lines, and the rule no longer sees the mistake.
