# hud

```stele
kind: container
purpose: "@jlg/hud — old comment layer: mount() renders pins, a picker and a panel into <hud-link-old>; serve.ts hosts a dir for review with hud-link's <hud-link> (--layer old: this one) and its thread machine."
commands:
  demo: bun run --filter '@jlg/hud' demo
  glyphs: bun run --filter '@jlg/hud' glyphs
  serve: bun packages/hud/src/serve.ts <dir> [--layer old] [--origin <url>]… [--port N] [--store FILE] [--watch <dir>]…
  test: bun run --filter '@jlg/hud' test
edges:
  depends: [packages/oxlint]
```

hud runs its layer, draft and socket machines on xstate for now; once they settle it swaps in its own interpreter, pinned to xstate by a test. The thread machine is hud-link's, written by hand (`@jlg/hud-link/thread`): `moves.ts` runs it for the server and the local link alike, the store holds its fields in `<hud-link>`'s shape, which that element reads and writes at `/__hud/link` (README § Serve), and the old wire's own shape, its `state` included, is derived from them by `wire`, to go when that wire closes.

<!-- @stele -->
<!-- @end -->

hud is not released from this repo and is likely moving to gigantic-code/hud: its changes carry no changeset.

The agent watches `/__hud/watch` and moves threads by the `POST` routes (README § Serve): a thread is read only by `POST /__hud/read`, never by a watch line; a watch with `?token=` is the actor and holds the lock, its moves carrying the token in `x-hud-token`, and one without observes. `/__hud/reload` carries the changed paths alone.

A status is at most four words, all hud's panel shows.

A status marks work in flight, never news: every status ends in a reply or resolve (the owner speaking mid-status leaves it standing), and a result goes in the reply, never in a closing status.
