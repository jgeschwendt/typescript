# hud

```stele
kind: container
purpose: "@jlg/hud — xstate comment layer: mount() renders pins, a picker and a thread panel into <hud-link>, layer and drafts kept in the tab; serve.ts hosts a dir for review and runs each thread's machine."
commands:
  demo: bun run --filter '@jlg/hud' demo
  glyphs: bun run --filter '@jlg/hud' glyphs
  serve: bun packages/hud/src/serve.ts <dir> [--port N] [--store FILE] [--watch <dir>]…
  test: bun run --filter '@jlg/hud' test
edges:
  depends: [packages/oxlint]
```

hud runs its machines on xstate for now; once they settle it swaps in its own interpreter, pinned to xstate by a test.

<!-- @stele -->
<!-- @end -->

hud is not released from this repo and is likely moving to gigantic-code/hud: its changes carry no changeset.

A status is at most four words: hud's panel shows four, the docs figure the first.

A status marks work in flight, never news: every status ends in a reply or resolve (the owner speaking mid-status leaves it standing), and a result goes in the reply, never in a closing status.
