// The wire between the review server (serve.ts), the layer's link (link.ts) and any other program that talks to
// either: every path, frame and line by name, so a consumer imports them and a rename breaks its build.
import type { Context } from '@jlg/hud-link/context';
import type { HudEvents, Inspect, Thread } from './mount.js';

/**
The paths the server answers itself, ahead of the directory or upstream it serves. `link` is `<hud-link>`'s, a socket and its `POST`, and `script` that element built for the browser; `client` is the old layer's. `reload` is a socket that carries each changed path as text. `shot` is a prefix: a thread's screenshot is `<shot><thread id>.png`. `watch` is the agent's socket, an actor's with `?token=<its own>`.
*/
const routes = {
  client: '/__hud/client.js',
  delete: '/__hud/delete',
  inspect: '/__hud/inspect',
  link: '/__hud/link',
  move: '/__hud/move',
  open: '/__hud/open',
  read: '/__hud/read',
  reload: '/__hud/reload',
  reply: '/__hud/reply',
  resolve: '/__hud/resolve',
  script: '/__hud/link.js',
  shot: '/__hud/shot/',
  status: '/__hud/status',
  threads: '/__hud/threads',
  watch: '/__hud/watch',
  ws: '/__hud/ws',
} as const;

/**
An agent's moves on a thread, each a `POST` to the route of its name, carrying the watch's token in the `x-hud-token` header while an actor holds the lock.
*/
type AgentMove = 'delete' | 'move' | 'open' | 'read' | 'reply' | 'resolve' | 'status';

/**
The body of an agent's move: `id` may be a unique prefix of the thread's, `text` is a reply's or a status's words, and `context`, `left` and `top` a move's pin: the element's whole context and a point on it, percent of its box.
*/
type AgentRequest = { context?: Context; id: string; left?: number; text?: string; top?: number };

/**
The header an agent's move carries its watch's token in.
*/
const token = 'x-hud-token';

/**
What the server answers when it does not take a request: no thread or several match, the machine refuses the move, or an inspect finds no tab, reply or element.
*/
type Refusal = { error: string };

/**
The answer to an agent's move: the thread after it (a read's with `moved` when the user re-pinned it since the last), or the refusal.
*/
type AgentResponse = Refusal | (Thread & { moved?: boolean });

/**
The owner's moves, each a frame on the `ws` channel named for the `hud:<name>` event that carries it.
*/
type Name = 'anchor' | 'delete' | 'edit' | 'open' | 'read' | 'reopen' | 'reply' | 'resolve';

/**
An owner's frame on the `ws` channel: the move's `name` and the thread fields it carries.
*/
type Detail = Omit<Thread, 'messages' | 'state' | 'status'> & {
  index?: number;
  name: Name;
  text: string;
};

/**
A browser's frames that are not a thread's: its page on connect, and the state it read for an inspect request (null: no such element).
*/
type Answer =
  | { name: 'hello'; page: string }
  | { name: 'inspect'; request: string; state: Inspect | null };

/**
The server's request for an element's live state, answered by the tab with an `inspect` frame carrying the same `request`.
*/
type Ask = { request: string; selector: string; x?: number; y?: number };

/**
The server's frames on the `ws` channel: every thread (on connect and after each move), a changed path to reload, or an inspect request.
*/
type Push = Thread[] | { inspect: Ask } | { reload: string };

/**
A line on the `watch` channel, the user's news alone, one per notice: the opening message of a thread (its context before the bar), a later one, a resolved thread opened again with no new word. Threads are named by the first eight characters of their id.
*/
type WatchLine =
  | `comment ${string} | ${string}`
  | `reply ${string} | ${string}`
  | `status ${string} open`;

/**
The DOM event that carries `name`'s detail on the old layer's `<hud-link-old>` host.
*/
const eventName = <Event extends keyof HudEvents>(name: Event): `hud:${Event}` => `hud:${name}`;

export {
  type AgentMove,
  type AgentRequest,
  type AgentResponse,
  type Answer,
  type Ask,
  type Detail,
  type Name,
  type Push,
  type Refusal,
  type WatchLine,
  eventName,
  routes,
  token,
};
