# @jlg/hud

A heads-up layer a page mounts once to leave comment threads pinned to its elements. Zero dependencies, no framework: data in, events out, no transport inside.

## Install

Not published to npm. Inside this workspace, depend on `"@jlg/hud": "workspace:*"` and `bun run build` the package (ESM plus declarations in `dist/`).

## Mount

```html
<hud></hud>
```

```ts
import { mount } from '@jlg/hud';

const hud = mount(); // the page's <hud>, or mount({ host, page, threads })
hud.threads = await load(); // setting threads or page re-renders
```

`<hud>` is a plain element, not a custom element: a custom element name needs a hyphen, and `attachShadow` is refused on an unknown element. `mount({ host = document.querySelector('hud'), page = location.pathname, threads = [] })` throws without one, renders into an inner `<div>` that owns a shadow root styled by a constructed stylesheet — so the page's CSS stays out and a CSP without `'unsafe-inline'` styles still works — and returns the handle. Nothing registers globally, nothing runs on import.

| handle            | does                                                                       |
| ----------------- | -------------------------------------------------------------------------- |
| `threads`, `page` | get, or set and re-render                                                  |
| `pick()`          | start the picker                                                           |
| `select(id)`      | open the panel on a thread and scroll its anchor into view; `''` closes it |
| `destroy()`       | remove the layer and every listener and observer                           |

Press `c` (outside inputs, textareas, contenteditable) or call `pick()`: the cursor turns to a crosshair and the element under it is outlined, Escape cancels, a click drops a hollow draft pin numbered as the next thread and opens a compose box — Enter sends, Shift+Enter breaks the line, Escape cancels and drops the draft, which the real pin replaces once the host sets `threads`. Pins for the current `page` sit where their selector resolves (none when it resolves to nothing, a hidden element, or a point a scrolled frame clips away) in a fixed, viewport-clipped layer that never widens the page, follow resize, scroll — the page's and any frame's — and DOM changes, and drag to re-anchor. An open pin shows its 1-based place among the page's open threads, a resolved one a dimmed check, both drawn by `glyph` as SVG outlines of IBM Plex Mono SemiBold, extracted at build time so no font loads, on a 10px box centred on whole pixels. Clicking a pin opens the panel: the page's threads, open first, each with its messages; an open one carries a reply box and a resolve button, a resolved one reopen and delete buttons.

## Events

Dispatched on the `<hud>` element as bubbling, composed `CustomEvent`s; the host answers by setting `threads`.

| event         | `detail`                   | when                       |
| ------------- | -------------------------- | -------------------------- |
| `hud:open`    | `{ selector, x, y, text }` | a new comment is sent      |
| `hud:reply`   | `{ id, text }`             | a reply is sent            |
| `hud:resolve` | `{ id }`                   | resolve is clicked         |
| `hud:reopen`  | `{ id }`                   | reopen is clicked          |
| `hud:delete`  | `{ id }`                   | delete is clicked          |
| `hud:anchor`  | `{ id, selector, x, y }`   | a pin is dropped           |
| `hud:select`  | `{ id }`                   | a pin or thread is clicked |

A thread of this page whose selector resolves to nothing is re-anchored, once per load, `settle` milliseconds (default 1500, an option of `mount`) after mount so a page that draws late is not mistaken for a lost one: hud reads its `context` (`<tag> "<label>" · under "<heading>"`) and pins it, at the same `x` and `y`, to the first element of that tag whose `alt`, `aria-label` or text starts with the label; else to the first visible figure or visual block (figure, img, svg, table, canvas, video, picture) under that heading's section, its first element, or the heading; then sends `hud:anchor` with the new selector. A thread with no `context`, or whose heading is gone too, stays lost.

Two events go the other way, dispatched by a page script on `<hud>`. `hud:show` with `detail: { id }` selects that thread and opens the panel on it, as a pin click does (an empty `id` closes the panel); `hud:select` answers it. `hud:paint` with `detail: { done, rect, scale? }` asks for a picture: on `<hud>` with `detail: { done, rect, scale? }`. The page is cloned at the dispatch, so a script may hide what must not appear in its own picture and restore it right after; `done(url)` gets the PNG data URL of the viewport `rect` (page coordinates are `rect` minus the scroll), or `''` when the paint failed.

| event         | `detail`                                      | dispatched by, on                                                                                                                                                                                                             |
| ------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hud:compose` | `{ target, x?, y? }` (percent, default 50)    | a page script, on `<hud>`: aims a point comment at `target` and opens the compose box there, hud:context firing; an open thread of this page already on `target` is shown instead; a target in hud or off the page is ignored |
| `hud:context` | `{ point, rect?, attach(state) }` (client px) | hud, on the picked element, as a comment is aimed (a point click, a box release, a re-pin; `rect` for a box): a listener calls `attach(obj)` synchronously, several shallow-merge, none attaches nothing                      |

A canvas figure answers `hud:context` with its camera, view and picked object, so the agent reads what the owner saw. The state is kept with the compose draft, sent as `inspect` on the `open` frame (or the `anchor` frame, which replaces it) and stored on the thread: read it from `GET /__hud/threads`; watch lines do not change.

## Thread

```ts
interface Thread {
  id: string;
  inspect?: Record<string, unknown>; // what the page attached through `hud:context`
  context?: string; // the pinned element for a text-only reader, `p "this tab's panel" · under "Threads"`
  messages: { at: string; author: 'agent' | 'user'; text: string }[];
  page: string;
  selector: string;
  status: 'open' | 'resolved';
  x: number; // percent of the anchored element's width
  y: number; // percent of its height
}
```

## Utils

| export                               | returns                                                                                                                                               |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `selectorFor(el)`                    | a selector unique in `el`'s document: `#id`, the tag, or `tag:nth-of-type`, grown up the tree                                                         |
| `resolve(selector, root = document)` | the matching element, or `undefined` (an invalid selector too)                                                                                        |
| `unique(selector, root = document)`  | whether exactly one element matches                                                                                                                   |
| `pinOf(el, clientX, clientY)`        | `{ x, y }` percentages of the point in `el`'s box, clamped to 0–100                                                                                   |
| `placeOf(el, { x, y })`              | `{ left, top }` document coordinates of that pin                                                                                                      |
| `visible(el)`                        | whether `el` renders                                                                                                                                  |
| `nearest(context)`                   | the live element a lost thread's `context` names: its tag and label, else the first figure under its heading; `undefined` when neither is found       |
| `glyph(text)`                        | an `<svg>` of `text` in IBM Plex Mono SemiBold outlines, 10px tall, one baseline for every digit, ink centred in an even width, filled `currentColor` |

## Theming

Set on `<hud>`; each falls back to the dark default.

| variable       | default                                |
| -------------- | -------------------------------------- |
| `--hud-accent` | `#8fb3e8`                              |
| `--hud-bg`     | `#07080a`                              |
| `--hud-fg`     | `#c9ccd1`                              |
| `--hud-font`   | `ui-sans-serif, system-ui, sans-serif` |
| `--hud-line`   | `#1d2025`                              |
| `--hud-muted`  | `#6b7079`                              |

## Serve

```sh
bun packages/hud/src/serve.ts <dir|url> [--port 8765] [--store FILE] [--watch <dir>]…
```

Live reload: a served `<dir>` and every repeatable `--watch <dir>` (the only watch against a url) are watched, dotfiles, `node_modules` and the store ignored, debounced 50 ms. A change publishes `{"reload": "<path under the watched dir>"}` on `/__hud/ws`: a `.css` swaps the stylesheets whose URL ends with that path in place (all of them when none does), keeping JS state; anything else reloads the page, scroll kept.

Given an `http://` or `https://` url instead of a dir, every non-`/__hud/*` request is fetched from that origin with the same method and path (redirects relayed, not followed), HTML getting the layer and anything else streaming through; the default store slugs its `host:port`. Serves `<dir>` on 127.0.0.1 with `Cache-Control: no-store`, every HTML response carrying `<hud></hud>` and `/__hud/client.js` (the layer, bundled on request) before `</body>`. Threads live in one JSON file, written via tmp and rename: `--store`, else `${XDG_STATE_HOME:-~/.local/state}/hud/<dir as a slug>.json`; missing or unreadable is no threads. A new thread carries `context`, what a text-only reader needs to know the pinned element — `img "Five stations…" · under "Data root"`: the tag, its `alt`, `aria-label` or first 120 characters, the nearest preceding heading — re-read on re-anchor. A box comment also carries a screenshot of its box as the page looked when it was drawn, live form state and open menus included: the layer paints the DOM in the page (`shot.ts`: clone with computed styles inlined, drawn through an SVG `foreignObject`), keeps it with the draft across a reload, and sends it as a PNG data URL in the `open` frame; the server stores it as a file and the thread carries only `shot: "/__hud/shot/<id>.png"`, shown at the top of its thread in the panel. Cross-origin images without CORS, frames, video and shadow DOM paint blank.

| channel                    | does                                                                                                                                                                                                                                                                                                                  |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WebSocket `/__hud/ws`      | the browser's: threads on connect and after every change; the client sends each `hud:*` event but `select`, as the user's                                                                                                                                                                                             |
| WebSocket `/__hud/watch`   | the agent's, one text line per frame: on connect every unanswered user message of an open thread, then each as it happens                                                                                                                                                                                             |
| `GET /__hud/shot/<id>.png` | a box comment's screenshot, written beside the store at `<store>.shots/<id>.png`; 404 unless `<id>` is a thread's with one                                                                                                                                                                                            |
| `GET /__hud/threads`       | every thread                                                                                                                                                                                                                                                                                                          |
| `GET /__hud/inspect`       | `?selector=<css>[&x=&y=][&page=<path>]` asks one tab (on `page`, else the newest; each says its page on connect) for the live `hud:context` state of that element, `x`, `y` percent of its box (default 50): `{ state }`; 404 no such element, 503 `{"error":"no tab"}`, 504 no reply in 2 s (`--inspect-timeout` ms) |
| `POST /__hud/reply`        | `{ id, text }` appends an `agent` message, clearing the status; `id` may be a unique prefix — 404 on none, 409 on several                                                                                                                                                                                             |
| `POST /__hud/resolve`      | `{ id }` resolves, clearing the status                                                                                                                                                                                                                                                                                |
| `POST /__hud/status`       | `{ id, text }` posts the status line the panel shows as `agent · <text>…`, `on it` when blank; repeat to update it; a status is at most four words: the panel shows four, the docs figure the first                                                                                                                   |

Watch lines, `<id8>` the id's first 8 characters, newlines flattened to spaces; agent messages send none:

```
comment <id8> <page> <context> | <text>
reply <id8> <page> | <text>
status <id8> <resolved|open>
deleted <id8>
```

## Demo

`bun run glyphs` regenerates `src/outlines.ts` from the `@ibm/plex-mono` devDependency (SIL Open Font License 1.1); the file is committed, so consumers need no font.

`bun run demo` serves a static page with the layer and an in-memory store on http://127.0.0.1:4173/.
