# @jlg/hud

A heads-up layer a page mounts once to leave comment threads pinned to its elements. Zero dependencies, no framework: data in, events out, no transport inside.

## Install

Not published to npm. Inside this workspace, depend on `"@jlg/hud": "workspace:*"` and `bun run build` the package (ESM plus declarations in `dist/`).

## Mount

```html
<hud-link></hud-link>
```

```ts
import { mount } from '@jlg/hud';

const hud = mount(); // the page's <hud-link>, or mount({ host, page, threads })
hud.threads = await load(); // setting threads or page re-renders
```

`<hud-link>` is a valid custom element name that hud does not define; it renders into an inner `<div>` that owns the shadow root. `mount({ host = document.querySelector('hud-link'), page = location.pathname, threads = [] })` throws without one, renders into an inner `<div>` that owns a shadow root styled by a constructed stylesheet — so the page's CSS stays out and a CSP without `'unsafe-inline'` styles still works — and returns the handle. Nothing registers globally, nothing runs on import.

| handle            | does                                                                       |
| ----------------- | -------------------------------------------------------------------------- |
| `threads`, `page` | get, or set and re-render                                                  |
| `pick()`          | start the picker                                                           |
| `select(id)`      | open the panel on a thread and scroll its anchor into view; `''` closes it |
| `destroy()`       | remove the layer and every listener and observer                           |

Press `c` (outside inputs, textareas, contenteditable) or call `pick()`: the cursor turns to a crosshair and the element under it is outlined, Escape cancels, a click drops a hollow draft pin numbered as the next thread and opens a compose box — Enter sends, Shift+Enter breaks the line, Escape cancels and drops the draft, which the real pin replaces once the host sets `threads`. Pins for the current `page` sit where their selector resolves (none when it resolves to nothing, a hidden element, or a point a scrolled frame clips away) in a fixed, viewport-clipped layer that never widens the page, follow resize, scroll — the page's and any frame's — and DOM changes, and drag to re-anchor. An open pin shows its 1-based place among the page's open threads, a resolved one a dimmed check, both drawn by `glyph` as SVG outlines of IBM Plex Mono SemiBold, extracted at build time so no font loads, on a 10px box centred on whole pixels. Clicking a pin opens the panel: the page's threads, open first, each with its messages; an open one carries a reply box and a resolve button, a resolved one reopen and delete buttons. Where the browser has Document Picture-in-Picture, the panel's header carries a pop-out control beside the filter: it floats the panel in its own window (pins stay on the page, a pin click still opens its thread there) and the same control, or closing the window, docks it back; a reload of the layer's document closes the window, so the rail returns docked and pops back out on the tab's next click or key (a window needs a gesture; if the browser refuses, it stays docked). The review server's live reload keeps the window: it swaps CSS in place or reloads the page's frame, never the layer's document.

`mount({ frame })` keeps the layer in one document and the page in another: `frame` is a same-origin `<iframe>` in the layer's document, filling the viewport from its top-left corner. Everything about the page is then read from the frame's document — selectors, pins, the picker and its crosshair, `c` and Escape pressed in it, scroll, resize and DOM changes, screenshots — and again on each load of the frame, when `page` becomes the frame's path, the page gets `settle` anew and what listened to the last document stops. The layer outlives those loads: the panel, a half-typed comment and a popped-out window stay as they are. The frame's document may carry a `<hud-link>` of its own, where the page's scripts meet the layer: every event below is dispatched on it as on the host (and on each load the events a mount sends, so a new page hears the threads, the state and the view), and what a page script dispatches on it is heard as on the host: its requests, and the owner's moves (`hud:open`, `hud:reply`, `hud:edit` and the rest a host sends on), each of which the layer dispatches once on the host, cancelling the page's when the host cancels. A frame showing another origin's page has no document to read: the layer falls back on its own until the frame comes back.

## Events

Dispatched on the `<hud-link>` element as bubbling, composed `CustomEvent`s; the host answers by setting `threads`.

| event         | `detail`                   | when                                                                                                                                                                                                                                                                                                                         |
| ------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hud:open`    | `{ selector, x, y, text }` | a new comment is sent                                                                                                                                                                                                                                                                                                        |
| `hud:edit`    | `{ id, index, text }`      | a comment of the user's is edited                                                                                                                                                                                                                                                                                            |
| `hud:read`    | `{ id }`                   | the user opens a thread with an unread agent answer                                                                                                                                                                                                                                                                          |
| `hud:reply`   | `{ id, text }`             | a reply is sent                                                                                                                                                                                                                                                                                                              |
| `hud:resolve` | `{ id }`                   | resolve is clicked                                                                                                                                                                                                                                                                                                           |
| `hud:reopen`  | `{ id }`                   | reopen is clicked                                                                                                                                                                                                                                                                                                            |
| `hud:delete`  | `{ id }`                   | delete is clicked                                                                                                                                                                                                                                                                                                            |
| `hud:anchor`  | `{ id, selector, x, y }`   | a pin is dropped                                                                                                                                                                                                                                                                                                             |
| `hud:select`  | `{ id }`                   | a pin or thread is clicked                                                                                                                                                                                                                                                                                                   |
| `hud:state`   | `{ draft, value }`         | mount and every layer transition: the tab's layer machine, one state a region (`panel`, `pointer`, `menu`, `actions`, `scope`, `resolved`, `link`), and `draft`, the anchor (`selector`, `x`, `y`, a box's `width` and `height`, as a thread's) of the comment being composed, absent when none is; never sent to the server |
| `hud:view`    | `{ resolved, scope }`      | the filter menu changes what the panel lists: `resolved` `hidden` or `shown`, `scope` `page` or `all`                                                                                                                                                                                                                        |
| `hud:threads` | `{ threads }`              | mount and whenever the thread list changes, whoever changed it (the host's `threads`, a server frame, a local move, `hud:agent`): for a page script that draws the threads; never sent to the server                                                                                                                         |

A thread of this page whose selector resolves to nothing is re-anchored, once per load, `settle` milliseconds (default 1500, an option of `mount`) after mount so a page that draws late is not mistaken for a lost one: hud reads its `context` (`<tag> "<label>" · under "<heading>"`) and pins it, at the same `x` and `y`, to the first element of that tag whose `alt`, `aria-label` or text starts with the label; else to the first visible figure or visual block (figure, img, svg, table, canvas, video, picture) under that heading's section, its first element, or the heading; then sends `hud:anchor` with the new selector. A thread with no `context`, or whose heading is gone too, stays lost.

Two events go the other way, dispatched by a page script on `<hud-link>`. `hud:show` with `detail: { id }` selects that thread and opens the panel on it, as a pin click does (an empty `id` closes the panel); `hud:select` answers it. `hud:paint` with `detail: { done, rect, scale? }` asks for a picture: on `<hud-link>` with `detail: { done, rect, scale? }`. The page is cloned at the dispatch, so a script may hide what must not appear in its own picture and restore it right after; `done(url)` gets the PNG data URL of the viewport `rect` (page coordinates are `rect` minus the scroll), or `''` when the paint failed.

| event         | `detail`                                      | dispatched by, on                                                                                                                                                                                                                                                                                                                              |
| ------------- | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hud:agent`   | `{ id, type, text? }`                         | a page script, on `<hud-link>`: an agent's move (`read`, `status`, `reply`, `resolve`, `delete`; `text` for the last words) on a thread the layer holds, through the thread machine, as the server applies it; cancelled when the thread is not here or the machine does not take it. For a page with no server, whose threads it keeps itself |
| `hud:compose` | `{ target, x?, y? }` (percent, default 50)    | a page script, on `<hud-link>`: aims a point comment at `target` and opens the compose box there, hud:context firing; an open thread of this page already on `target` is shown instead; a target in hud or off the page is ignored                                                                                                             |
| `hud:context` | `{ point, rect?, attach(state) }` (client px) | hud, on the picked element, as a comment is aimed (a point click, a box release, a re-pin; `rect` for a box): a listener calls `attach(obj)` synchronously, several shallow-merge, none attaches nothing                                                                                                                                       |

A canvas figure answers `hud:context` with its camera, view and picked object, so the agent reads what the owner saw. The state is kept with the compose draft, sent as `inspect` on the `open` frame (or the `anchor` frame, which replaces it) and stored on the thread: read it from `GET /__hud/threads`; watch lines do not change.

## Link

The layer machine's `link` region says where the tab's threads live, `hud.link`: `server`, `local` or `static`. `mount({ served: true })` names a page a hud server serves (the server's `<hud-link server>`; `client.ts` reads the attribute, and on `shell` beside it makes the frame it hands to `mount` and `link`), which starts `server` and draws a link button in the panel header, `aria-label` `connected` or `local only`, pressed while local. Local is the owner's choice, kept with the tab and surviving a reload, or `static`, a page with no server, whatever the tab kept, and no button. `link.ts` follows the state: `server` opens the socket and draws its frames; `local` closes it, never reconnecting, sends nothing and ignores any late frame, and runs the owner's moves (`hud:open` … `hud:anchor`) through the same thread machine as the server (`moves.ts`), the list kept in `localStorage` under `hud:local`, one for the origin, and every move announced by `hud:threads`; `hud:agent` plays the agent on it. The two lists stay apart: local threads are never pushed to the server, and going back shows the server's last frame until it sends the next. `link(hud, host, frame)`, the frame `hud` was mounted with, reads the page in the frame: the element a move or an `inspect` ask names, the stylesheets a `.css` reload swaps, the window any other reload reloads and whose scroll it restores. On each load of the frame the tab takes the page's title (and follows its `<title>` as the page changes it) and its address through `history.replaceState`, so reloading the tab lands on the same page, and says `hello` again with the new `page`.

`bun run --filter '@jlg/hud' docs` bundles `client.ts` (xstate included) to `docs/build/hud.js` for a static page: `<hud-link></hud-link>` and `<script type="module" src="build/hud.js" data-hud></script>`, the layer in the page itself, no frame. The review server drops that script from the page it frames (swaps it for its own `/__hud/client.js` when the page is not framed) and marks the page's `<hud-link>` as `server`, so a page loads one layer either way.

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

Set on `<hud-link>`; each falls back to the dark default.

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

Live reload: a served `<dir>` and every repeatable `--watch <dir>` (the only watch against a url) are watched, dotfiles, `node_modules` and the store ignored, debounced 50 ms. A change publishes, once per new mtime, size or deletion (an event that leaves the file as it was, a late echo or a chmod, sends nothing), `{"reload": "<path under the watched dir>"}` on `/__hud/ws`: a `.css` swaps the stylesheets whose URL ends with that path in place (all of them when none does), keeping JS state; anything else reloads the page's frame, scroll kept, and nothing of the layer: the panel, a comment being typed and its keystrokes stay.

The layer and the page are two documents of one URL, told apart by the request's `Sec-Fetch-Dest`, so no path is rewritten and an upstream sees the paths it always did. A tab's own navigation (`document`, a `GET`) gets the shell whatever the path holds, the upstream not asked: `<hud-link server shell>` and `/__hud/client.js` (the layer, bundled on request), which frames the tab's URL under itself, full viewport, no chrome. The frame's request (`iframe`) gets the page, its HTML carrying `<hud-link server></hud-link>` before `</body>` and no script; a link followed in the frame stays in it and the tab's title and address follow (see Link), and one that leaves the frame (`target="_top"`, a new tab) gets a shell again. A request that says neither (curl, a browser without the header, a form posted from the tab) gets the page with both the element and the script: the layer in the page itself, the whole page reloading on a change. `/__hud/*` is never framed. A page that busts out of frames reloads forever, and one that navigates its frame to another origin leaves the layer with nothing to pin until it comes back.

Given an `http://` or `https://` url instead of a dir, every non-`/__hud/*` request is fetched from that origin with the same method, path, body, `Content-Type` and `Origin` (redirects relayed, not followed), HTML getting the layer and anything else streaming through; the default store slugs its `host:port`. Every request and WebSocket upgrade is refused 403 unless its `Host` is `127.0.0.1:<port>` or `localhost:<port>` and its `Origin`, when it sends one, is the same over `http://`. Serves `<dir>` on 127.0.0.1 with `Cache-Control: no-store`; a page that loads hud itself keeps its own `<hud-link>`, marked `server` (see Link). Threads live in one JSON file, written via tmp and rename: `--store`, else `${XDG_STATE_HOME:-~/.local/state}/hud/<dir as a slug>.json`; missing or unreadable is no threads. Each thread holds the thread machine's fields (`status`, `turn`, `read`, `activity`; `read` is the one receipt, whoever's turn it is having read the other's latest; the machine is `@jlg/hud-link`'s `thread.ts`), and a store from before them, or with a `seen` beside `read`, is rewritten on load, the file as it was kept once as `<store>.bak`. Opening a resolved thread hands it to the agent, unread. A new thread carries `context`, what a text-only reader needs to know the pinned element — `img "Five stations…" · under "Data root"`: the tag, its `alt`, `aria-label` or first 120 characters, the nearest preceding heading — re-read on re-anchor. A box comment also carries a screenshot of its box as the page looked when it was drawn, live form state and open menus included: the layer paints the DOM in the page (`shot.ts`: clone with computed styles inlined, drawn through an SVG `foreignObject`), keeps it with the draft across a reload, and sends it as a PNG data URL in the `open` frame; the server stores it as a file and the thread carries only `shot: "/__hud/shot/<id>.png"`, shown at the top of its thread in the panel. Cross-origin images without CORS, frames, video and shadow DOM paint blank.

| channel                    | does                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WebSocket `/__hud/ws`      | the browser's: threads on connect and after every change, each with the `state` this wire reads (`open.waiting.queued`, …), derived from the stored fields; the client sends the user's moves, `anchor`, `delete`, `edit`, `open`, `read`, `reopen`, `reply` and `resolve`, and answers an `inspect` ask; `select`, `view`, `state` and `threads` stay in the tab |
| WebSocket `/__hud/watch`   | the agent's, one text line per frame: on connect every unanswered user message of an open thread (and a resolved thread opened again, as its `status` line), then each as it happens; a line sent to a watcher marks its thread read by the agent                                                                                                                 |
| `GET /__hud/shot/<id>.png` | a box comment's screenshot, written beside the store at `<store>.shots/<id>.png`; 404 unless `<id>` is a thread's with one                                                                                                                                                                                                                                        |
| `GET /__hud/threads`       | every thread, each with its derived `state`                                                                                                                                                                                                                                                                                                                       |
| `GET /__hud/inspect`       | `?selector=<css>[&x=&y=][&page=<path>]` asks one tab (on `page`, else the newest; each says its page on connect) for the live `hud:context` state of that element, `x`, `y` percent of its box (default 50): `{ state }`; 404 no such element, 503 `{"error":"no tab"}`, 504 no reply in 2 s (`--inspect-timeout` ms)                                             |
| `POST /__hud/read`         | `{ id }` marks an unread thread read by the agent, its first move: a status, reply or resolve before it is 409, and so is a second read                                                                                                                                                                                                                           |
| `POST /__hud/delete`       | `{ id }` deletes the thread, as the owner's delete does: the either-side event                                                                                                                                                                                                                                                                                    |
| `POST /__hud/reply`        | `{ id, text }` appends an `agent` message, ending the status and handing the user the turn; `id` may be a unique prefix — 404 on none, 409 on several                                                                                                                                                                                                             |
| `POST /__hud/resolve`      | `{ id }` resolves, clearing the status                                                                                                                                                                                                                                                                                                                            |
| `POST /__hud/status`       | `{ id, text }` posts the status line the panel shows as `agent · <text>…`, `on it` when blank; repeat to update it; work beside the turn, it moves no turn and no receipt; a status is at most four words, all the panel shows                                                                                                                                    |

Watch lines, `<id8>` the id's first 8 characters, newlines flattened to spaces; agent messages send none:

```
comment <id8> <page> <context> | <text>
reply <id8> <page> | <text>
status <id8> <resolved|open>
deleted <id8>
```

A program that talks to the server imports the wire instead of spelling it: `@jlg/hud/protocol` exports `routes` (every path above by name), `eventName` (a `HudEvents` key's `hud:<name>`) and the types of each body, frame and watch line (`AgentRequest`, `AgentResponse`, `Detail`, `Push`, `WatchLine`), and `Bun.resolveSync('@jlg/hud/serve', dir)` is the server's file to run. Both resolve to source, so they need no build; the types come from `dist/`.

## Demo

`bun run glyphs` regenerates `src/outlines.ts` from the `@ibm/plex-mono` devDependency (SIL Open Font License 1.1); the file is committed, so consumers need no font.

`bun run demo` serves a static page with the layer and an in-memory store on http://127.0.0.1:4173/.
