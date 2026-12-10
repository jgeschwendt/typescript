# hud

```stele
kind: container
purpose: "@jlg/hud — the review server: serve.ts hosts a dir or an upstream with hud-link's <hud-link>, keeps the threads in one store on hud-link's thread machine, and gives the agent its routes and watch."
commands:
  glyphs: bun run --filter '@jlg/hud' glyphs
  serve: bun packages/hud/src/serve.ts <dir> [--origin <url>]… [--port N] [--store FILE] [--watch <dir>]…
  test: bun run --filter '@jlg/hud' test
edges:
  depends: [packages/oxlint]
```

The thread machine is hud-link's, written by hand (`@jlg/hud-link/thread`): `moves.ts` runs it for the server, and the store holds its fields in `<hud-link>`'s shape, the one shape every way out sends, `<hud-link>`'s at `/__hud/link` and the agent's alike (README § Serve). `glyphs` writes hud-link's `src/outlines.ts` from the `@ibm/plex-mono` devDependency.

<!-- @stele -->
<!-- @end -->

hud is not released from this repo and is likely moving to gigantic-code/hud: its changes carry no changeset.

The agent watches `/__hud/watch` and moves threads by the `POST` routes (README § Serve): a thread is read only by `POST /__hud/read`, never by a watch line; a watch with `?token=` is the actor and holds the lock, its moves carrying the token in `x-hud-token`, and one without observes. `/__hud/reload` carries the changed paths alone.

A status is at most four words, all hud's panel shows.

A status marks work in flight, never news: every status ends in a reply or resolve (the owner speaking mid-status leaves it standing), and a result goes in the reply, never in a closing status.
