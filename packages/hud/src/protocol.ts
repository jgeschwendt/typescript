// The wire between the review server (serve.ts), `<hud-link>` and the agent: every path, shape and line by name, so a
// consumer imports them and a rename breaks its build.
import type { Context } from '@jlg/hud-link/context';
import type { Life } from '@jlg/hud-link/thread';

/**
The paths the server answers itself, ahead of the directory or upstream it serves. `link` is `<hud-link>`'s, a socket and its `POST`, and `script` that element built for the browser. `reload` is a socket that carries each changed path as text. `shot` is a prefix: a thread's screenshot is `<shot><thread id>.png`. `watch` is the agent's socket, an actor's with `?token=<its own>`.
*/
const routes = {
  delete: '/__hud/delete',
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
} as const;

/**
What the page attached to a comment through `hud:context`, for the agent to read.
*/
type Inspect = Record<string, unknown>;

/**
A message of a thread, under its id: the opening one's is the thread's. `at` and `edited` are ISO times.
*/
type Message = {
  at: string;
  author: 'agent' | 'user';
  edited?: string;
  id: string;
  text: string;
};

/**
A line on the `watch` channel, the user's news alone, one per notice: the opening message of a thread (its context before the bar), a later one, a resolved thread opened again with no new word. Threads are named by the first eight characters of their id.
*/
type WatchLine =
  | `comment ${string} | ${string}`
  | `reply ${string} | ${string}`
  | `status ${string} open`;

/**
A thread as the store holds it and every way out sends it, `<hud-link>`'s socket and the agent's routes alike: the thread machine's fields (`status`, `turn`, `read`, `activity`), the element's whole `context` and a point on it (`left`, `top`, percent of its box; none: the element itself) or the box it starts (`width`, `height`), a box's screenshot as the URL the server serves it at (`image`), the page's `inspect`, and its messages. `moved` says the user re-pinned it since the agent's last read; `news` is the watch line that left it waiting on the agent, unread.
*/
type Thread = Omit<Life, 'status'> & {
  context: Context;
  height?: number | undefined;
  id: string;
  image?: string | undefined;
  inspect?: Inspect | undefined;
  left?: number | undefined;
  messages: Message[];
  moved?: boolean | undefined;
  news?: WatchLine | undefined;
  page: string;
  status: 'open' | 'resolved';
  top?: number | undefined;
  width?: number | undefined;
};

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
What the server answers when it does not take a request: no thread or several match, or the machine refuses the move.
*/
type Refusal = { error: string };

/**
The answer to an agent's move: the thread after it (a read's with `moved` when the user re-pinned it since the last, a delete's `status` `deleted`), or the refusal.
*/
type AgentResponse = Refusal | (Omit<Thread, 'status'> & { status: Life['status'] });

/**
The actions of `<hud-link>`'s writes, each the `action` of a `POST` to `link`.
*/
type Name = 'anchor' | 'delete' | 'edit' | 'open' | 'read' | 'reopen' | 'reply' | 'resolve';

export {
  type AgentMove,
  type AgentRequest,
  type AgentResponse,
  type Inspect,
  type Message,
  type Name,
  type Refusal,
  type Thread,
  type WatchLine,
  routes,
  token,
};
