---
'@jlg/hud': patch
---

`@jlg/hud`: the review server answers only its own pages. A request or WebSocket upgrade whose `Host` is not `127.0.0.1:<port>` or `localhost:<port>`, or whose `Origin` is another site's, gets 403; one with no `Origin` (curl, an agent's fetch) still passes. A relayed request now reaches the upstream with its body, `Content-Type` and `Origin`, and a relayed upgrade with its `Origin`.
