import type { Event } from '@jlg/hud-link/thread';
import type { Inspect } from './mount.js';
import {
  type Move,
  type Old,
  type Outcome,
  type Pin,
  type Stored,
  birth,
  flipped,
  kinds,
  migrate,
  owner,
  pinned,
  queued,
  reading,
  refused,
  said,
  stale,
  stateOf,
  apply as step,
  wire,
} from './moves.js';
import {
  type AgentMove,
  type AgentRequest,
  type Answer,
  type Detail,
  type Name,
  type Push,
  type Refusal,
  type WatchLine,
  routes,
} from './protocol.js';

type Reply = Inspect | null | undefined;
type Route = [name: AgentMove, event: Event];
// a write of `<hud-link-next>`, the body of its `POST`: the action and the thread's id, with `context` (and `text`)
// for an `open`, `context`, `left` and `top` for an `anchor`, `message` and `text` for an `edit` or a `reply`
type Write = Pick<Pin, 'context' | 'left' | 'top'> & {
  action: Name;
  id: string;
  message?: string;
  page: string;
  text?: string;
};

const { existsSync, mkdirSync, renameSync, rmSync, statSync, watch, writeFileSync } =
  process.getBuiltinModule('node:fs');
const { dirname, join, resolve } = process.getBuiltinModule('node:path');

// a burst of file events becomes one frame per path after this many milliseconds
const debounce = 50;
const headers = { 'cache-control': 'no-store' };
const channels = new Set<string>([routes.watch, routes.ws]);
const load: (text: string) => Old[] = JSON.parse;
const read: (text: string) => AgentRequest = JSON.parse;
const written: (text: string) => Write = JSON.parse;
// every frame a browser is sent is one of the protocol's
const push = (frame: Push): string => JSON.stringify(frame);
const frameOf: (text: string) => Answer | Detail = JSON.parse;
// Bun's WebSocket takes headers; lib DOM types its constructor without them
const construct: (
  target: typeof WebSocket,
  rest: [URL | string, Bun.WebSocketOptions],
) => WebSocket = Reflect.construct;
const option = (name: string): string | undefined =>
  Bun.argv.find((_argument, index, argv) => argv[index - 1] === `--${name}`);
const options = (name: string): string[] =>
  Bun.argv.flatMap((argument, index, argv) => (argv[index - 1] === `--${name}` ? [argument] : []));
// an inspect request gets this long to be answered by the tab (milliseconds)
const inspectTimeout = Number(option('inspect-timeout') ?? 2000);
const target = String(Bun.argv[2]);
const upstream = /^https?:\/\//u.test(target) ? new URL(target) : undefined;
const root = resolve(target);
const store =
  option('store') ??
  `${Bun.env['XDG_STATE_HOME'] ?? `${Bun.env['HOME']}/.local/state`}/hud/${(upstream?.host ?? root.slice(1)).replaceAll(/[^\w.-]+/gu, '-')}.json`;
mkdirSync(dirname(store), { recursive: true });
// a box comment's screenshot lives beside the store, one `<thread id>.png` each
const shots = `${store}.shots`;
const shotPath = (id: string): string => `${shots}/${id}.png`;
const shotName = /^(?<id>[\w-]+)\.png$/u;
const pngData = /^data:image\/png;base64,(?<base64>[\w+/=]+)$/u;

/**
The store's threads in the thread machine's fields and `<hud-link-next>`'s shape (moves.ts `migrate`). A store from before either (a thread in the old wire's shape, a message with no id), or one still holding the user's own receipt (`seen`), is rewritten at once, the file as it was kept beside it as `<store>.bak`, written once and never over an earlier copy.
*/
const threads: Stored[] = [];
const save = (): void => {
  writeFileSync(`${store}.tmp`, JSON.stringify(threads, undefined, 1));
  renameSync(`${store}.tmp`, store);
};
const recall = async (): Promise<[text: string, stored: Stored[], isOld: boolean]> => {
  try {
    const text = await Bun.file(store).text();
    const stored = load(text);
    return [text, stored.map((thread) => migrate(thread)), stored.some((thread) => stale(thread))];
  } catch {
    // missing or unreadable: no threads
    return ['', [], false];
  }
};
const [text, stored, isOld] = await recall();
threads.push(...stored);
if (isOld) {
  if (!existsSync(`${store}.bak`)) {
    writeFileSync(`${store}.bak`, text);
  }
  save();
}

/**
What a watcher is sent on connect: every user message of an open thread since the agent's last, and for an open thread waiting on the agent, unread, with none (a resolved one opened again), the line that said so.
*/
const unanswered = (): [Stored, WatchLine][] =>
  threads
    .filter(({ status }) => status === 'open')
    .flatMap((thread): [Stored, WatchLine][] => {
      const lines = thread.messages
        .slice(thread.messages.findLastIndex(({ author }) => author === 'agent') + 1)
        .map((message): [Stored, WatchLine] => [thread, said(thread, message)]);
      return lines.length === 0 && stateOf(thread) === queued ? [[thread, flipped(thread)]] : lines;
    });
const matching = (id: string): Stored[] => threads.filter((thread) => thread.id.startsWith(id));

// who is listening on the watch channel: a user line they were sent is read
const watching = new Set<Bun.ServerWebSocket<string>>();

/**
Move `thread` through the thread machine (moves.ts); a deleted one leaves the list and loses its screenshot.
*/
const apply = (thread: Stored, move: Move): Outcome => {
  const outcome = step(thread, move);
  if (outcome.gone === true) {
    threads.splice(threads.indexOf(thread), 1);
    rmSync(shotPath(thread.id), { force: true });
  }
  return outcome;
};

// the threads frame of the old wire: every thread in that wire's shape, each with its derived `state`
const framed = (): string => push(threads.map((thread) => wire(thread)));

// the channel of `<hud-link-next>`'s sockets on `page`, a socket's data and its topic: the route and the page
const doorway = `${routes.link}?page=`;
const doorOf = (page: string): string => `${doorway}${page}`;
// the state frame of the new wire: the threads of `page`, as stored
const paged = (page: string): string =>
  JSON.stringify(threads.filter((thread) => thread.page === page));

/**
Persist what `outcome` left of the `moved` threads: mark its receipts read by the agent when one is watching, publish the threads to every old browser, each changed thread, whole, to the new sockets on its page (the page's state for a deleted one) and the lines to every watcher; returns the old wire's threads frame.
*/
const commit = (
  to: Bun.Server<string> | Bun.ServerWebSocket<string>,
  { gone, lines, receipts }: Outcome,
  moved: Stored[],
): string => {
  // a receipt whose thread the agent had read already changes nothing
  const delivered = (watching.size > 0 ? receipts : []).filter(
    (thread) => apply(thread, reading).error === undefined,
  );
  const frame = framed();
  const changed = new Set([...moved, ...delivered]);
  save();
  to.publish(routes.ws, frame);
  for (const thread of changed) {
    to.publish(doorOf(thread.page), gone === true ? paged(thread.page) : JSON.stringify(thread));
  }
  for (const line of lines) {
    to.publish(routes.watch, line);
  }
  return frame;
};

// the agent's moves, each one event of the thread machine: on an unread thread only its read is taken
const agents = new Map<string, Route>([
  [routes.delete, ['delete', 'agent.delete']],
  [routes.read, ['read', 'agent.read']],
  [routes.reply, ['reply', 'agent.reply']],
  [routes.resolve, ['resolve', 'agent.resolve']],
  [routes.status, ['status', 'agent.status']],
]);

const fail = (status: number, error: string): Response =>
  Response.json({ error } satisfies Refusal, { headers, status });

const agent = (bun: Bun.Server<string>, [name, event]: Route, detail: AgentRequest): Response => {
  const found = matching(detail.id);
  const [thread] = found;
  if (!thread || found.length > 1) {
    return fail(thread ? 409 : 404, `${found.length} threads match`);
  }
  const outcome = apply(thread, { author: 'agent', detail, event, name });
  if (outcome.error !== undefined) {
    return fail(409, outcome.error);
  }
  commit(bun, { ...outcome, receipts: [] }, [thread]);
  // the old wire answers a delete with the thread it deleted, said so in its `state`
  return Response.json(
    { ...wire(thread), ...(outcome.gone === true && { state: 'deleted' }) },
    { headers },
  );
};

// a write of the new wire answered: its status and nothing else, a refusal's too
const answer = (status: number): Response => new Response(undefined, { headers, status });

/**
What a write is answered before the machine is asked, `index` the place of the message it names: 404 for a thread the store does not hold, or an edit of a message the thread lacks; 204 for an `open` or a `reply` sent again, under an id the store already holds, which adds nothing; else undefined.
*/
const unasked = (action: Name, isHeld: boolean, index: number): number | undefined => {
  if ((!isHeld && action !== 'open') || (action === 'edit' && index === -1)) {
    return 404;
  }
  return (isHeld && action === 'open') || (action === 'reply' && index !== -1) ? 204 : undefined;
};

/**
A write as the user's move: the machine event of its action, its message by place for an edit and by the page's id for a reply, its pin the context and the point alone.
*/
const moveOf = (
  { action, context, left, message, text: words, top }: Write,
  index: number,
): Move => ({
  author: 'user',
  detail: { index, message, pin: { context, left, top }, text: words },
  event: kinds[action],
  name: action,
});

/**
The user's `move` of `thread` through the machine, a new thread's `open` joining the store: 204, what it changed reaching every way in as an old socket's move does; 409 when the machine refuses it, or it edits the agent's message.
*/
const taken = (bun: Bun.Server<string>, thread: Stored, move: Move): number => {
  const outcome = apply(thread, move);
  if (outcome.error !== undefined) {
    return 409;
  }
  if (move.name === 'open') {
    threads.push(thread);
  }
  commit(bun, outcome, [thread]);
  return 204;
};

/**
A write of `<hud-link-next>`, the JSON `body` of its `POST`, run through the thread machine as the user's, on the thread of its whole id or, an `open`, a new one under it; answered by its status alone.
*/
const door = (bun: Bun.Server<string>, body: string): Response => {
  const write = written(body);
  const { action, context, id, message, page } = write;
  const held = threads.find((thread) => thread.id === id);
  const thread = held ?? birth({ context, id, page });
  const index = thread.messages.findIndex((found) => found.id === message);
  const status = unasked(action, held !== undefined, index);
  return answer(status ?? taken(bun, thread, moveOf(write, index)));
};

const missing = (): Response => new Response('not found', { headers, status: 404 });
const client = `<script type="module" src="${routes.client}"></script>`;
// what a tab navigating to any page gets: the layer alone, which frames that same URL under itself and outlives its reloads
const shell = `<!doctype html><html><head><meta charset="utf-8"><meta name="color-scheme" content="light dark"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{height:100%;margin:0;overflow:hidden}iframe{border:0;display:block;height:100%;width:100%}</style></head><body><hud-link server shell></hud-link>${client}</body></html>`;
// a page that loads hud itself, `<hud-link>` and a `data-hud` script: the server marks the host served and puts its own build, or under the shell nothing, in the script's place
const owned = /<script\b[^>]*\bdata-hud\b[^>]*><\/script>/u;

/**
The page with its `<hud-link server>`: for the shell's frame the element alone, where the page's scripts meet the layer above them; for a client that does not say what it loads the page for (no `Sec-Fetch-Dest`: curl, an old browser), the layer's script too, the page reloading whole as it did before the shell.
*/
const inject = (html: string, { headers: sent }: Request): string => {
  const script = sent.get('sec-fetch-dest') === 'iframe' ? '' : client;
  return owned.test(html)
    ? html.replace(owned, () => script).replace(/<hud-link(?=[\s>])/u, '<hud-link server')
    : html.replace('</body>', () => `<hud-link server></hud-link>${script}</body>`);
};

/**
The headers of `from` named in `names`, set on `to`.
*/
const pass = (from: Headers, names: string[], to = new Headers()): Headers => {
  for (const name of names) {
    const value = from.get(name);
    if (value !== null) {
      to.set(name, value);
    }
  }
  return to;
};

/**
Whether a request came to this server from one of its own pages or from no page at all: its Host is the bound address or localhost on the listening port, and its Origin, when it carries one, is the same. Anything else is another site in the browser reaching for the threads.
*/
const own = (request: Request, bun: Bun.Server<string>): boolean => {
  const origins = new Set([bun.url.origin, bun.url.origin.replace('127.0.0.1', 'localhost')]);
  // a request with no Host has a bare path, no origin: refused
  return (
    origins.has(String(URL.parse(request.url)?.origin)) &&
    origins.has(request.headers.get('origin') ?? bun.url.origin)
  );
};

/**
Fetch the request's path from the upstream with its method, body, content-type and Origin, redirects left to the browser; relay status, content-type and location, the layer injected into HTML.
*/
const relay = async (request: Request, { pathname, search }: URL): Promise<Response> => {
  const { body, headers: sent, method } = request;
  // dot-relative: a path opening `//` is a path, never a protocol-relative host
  const response = await fetch(new URL(`.${pathname}${search}`, upstream), {
    body,
    headers: pass(sent, ['content-type', 'origin']),
    method,
    redirect: 'manual',
  });
  const relayed = pass(response.headers, ['content-type', 'location'], new Headers(headers));
  const html = relayed.get('content-type')?.startsWith('text/html') === true;
  return new Response(html ? inject(await response.text(), request) : response.body, {
    headers: relayed,
    status: response.status,
  });
};

const bundle = async (): Promise<Response> => {
  const { outputs } = await Bun.build({ entrypoints: [`${import.meta.dir}/client.ts`] });
  return new Response(outputs[0], { headers });
};
const serveFile = async (request: Request, { pathname }: URL): Promise<Response> => {
  const file = Bun.file(join(root, pathname.endsWith('/') ? `${pathname}index.html` : pathname));
  if (!(await file.exists())) {
    return missing();
  }
  const body = file.type.startsWith('text/html') ? inject(await file.text(), request) : file;
  return new Response(body, { headers: { ...headers, 'content-type': file.type } });
};

/**
The shell, for a tab's own navigation (`Sec-Fetch-Dest: document`, a GET): whatever the path holds, since the frame under it asks for the same URL and is told apart by that header, the upstream seeing one request and the same path.
*/
const framing = ({ headers: sent, method }: Request): Response | undefined =>
  method === 'GET' && sent.get('sec-fetch-dest') === 'document'
    ? new Response(shell, { headers: { ...headers, 'content-type': 'text/html;charset=utf-8' } })
    : undefined;

/**
The screenshot of an `open` frame written beside the store, and its URL; none when the frame has no PNG data URL.
*/
const stash = (id: string, data = ''): Pick<Stored, 'shot'> => {
  const base64 = pngData.exec(data)?.groups?.['base64'];
  if (base64 === undefined) {
    return {};
  }
  mkdirSync(shots, { recursive: true });
  writeFileSync(shotPath(id), Buffer.from(base64, 'base64'));
  return { shot: `${routes.shot}${id}.png` };
};

/**
A thread's screenshot from disk, 404 for any id that is not a thread's with one; the id's characters cannot name another path. A UUID's file never changes, so it caches for good.
*/
const shotFile = async (pathname: string): Promise<Response | undefined> => {
  const id = pathname.startsWith(routes.shot)
    ? shotName.exec(pathname.slice(routes.shot.length))?.groups?.['id']
    : undefined;
  if (id === undefined) {
    return undefined;
  }
  const file = Bun.file(shotPath(id));
  return threads.some((thread) => thread.id === id && thread.shot !== undefined) &&
    (await file.exists())
    ? new Response(file, {
        headers: {
          'cache-control': 'private, max-age=31536000, immutable',
          'content-type': 'image/png',
        },
      })
    : missing();
};

// the browsers on the ws channel that said their page, oldest first
const tabs = new Map<Bun.ServerWebSocket<string>, string>();
// the inspect requests awaiting their tab's state
const asks = new Map<string, (state: Reply) => void>();

/**
Ask `tab` for the state a `hud:context` on `selector` attaches; undefined when it says nothing in time, null when nothing matches.
*/
const ask = async (tab: Bun.ServerWebSocket<string>, inspect: object): Promise<Reply> => {
  const request = crypto.randomUUID();
  const waiting = Promise.withResolvers<Reply>();
  asks.set(request, waiting.resolve);
  const timer = setTimeout(waiting.resolve, inspectTimeout);
  tab.send(JSON.stringify({ inspect: { ...inspect, request } }));
  const state = await waiting.promise;
  clearTimeout(timer);
  asks.delete(request);
  return state;
};

/**
A browser's frame that is not a thread event: it says its page, or answers an inspect request (one nobody awaits is dropped).
*/
const answered = (socket: Bun.ServerWebSocket<string>, frame: Answer): void => {
  if (frame.name === 'hello') {
    tabs.set(socket, frame.page);
  } else {
    asks.get(frame.request)?.(frame.state);
  }
};

const number = (query: URLSearchParams, name: string): number | undefined =>
  query.has(name) ? Number(query.get(name)) : undefined;

/**
`GET <routes.inspect>?selector=&x=&y=&page=`: the live state of the element in the newest tab, on `page` when given.
*/
const inspecting = async ({ searchParams: query }: URL): Promise<Response> => {
  const page = query.get('page');
  const tab = [...tabs].findLast(([, shown]) => page === null || shown === page)?.[0];
  if (!tab) {
    return fail(503, 'no tab');
  }
  const state = await ask(tab, {
    selector: query.get('selector'),
    x: number(query, 'x'),
    y: number(query, 'y'),
  });
  if (state === undefined) {
    return fail(504, 'no reply');
  }
  return state === null ? fail(404, 'no such element') : Response.json({ state }, { headers });
};

const pages: Record<string, (url: URL) => Promise<Response> | Response> = {
  [routes.client]: bundle,
  [routes.inspect]: inspecting,
  [routes.threads]: () =>
    Response.json(
      threads.map((thread) => wire(thread)),
      { headers },
    ),
};

/**
A new thread from an `open` frame, born in the machine's first state; returns its id.
*/
const born = (detail: Detail): string => {
  const id = crypto.randomUUID();
  threads.push(birth({ ...pinned(detail), id, page: detail.page }, stash(id, detail.shot)));
  return id;
};

// upstream sockets behind a relayed upgrade, by the id kept as the hud socket's data
const links = new Map<string, WebSocket>();

/**
Upgrade a hud channel under its path, `<hud-link-next>`'s under its path and page; any other upgrade (an upstream is set) opens the matching socket to the upstream, same path and search, the requested subprotocols and the Origin forwarded.
*/
const dial = (request: Request, { pathname, search }: URL): WebSocket => {
  const link = construct(WebSocket, [
    new URL(`.${pathname}${search}`, upstream?.href.replace(/^http/u, 'ws')),
    {
      headers: pass(request.headers, ['origin']),
      protocols: request.headers.get('sec-websocket-protocol')?.split(/\s*,\s*/u) ?? [],
    },
  ]);
  link.binaryType = 'arraybuffer';
  return link;
};

// a hud channel's data, undefined for any other path: its path, `<hud-link-next>`'s with its page
const channelOf = ({ pathname, searchParams }: URL): string | undefined => {
  if (pathname === routes.link) {
    return doorOf(searchParams.get('page') ?? '');
  }
  return channels.has(pathname) ? pathname : undefined;
};

const upgrade = (request: Request, url: URL, bun: Bun.Server<string>): boolean => {
  const data = channelOf(url);
  if (data !== undefined) {
    return bun.upgrade(request, { data });
  }
  const link = dial(request, url);
  const id = crypto.randomUUID();
  links.set(id, link);
  const upgraded = bun.upgrade(request, { data: id });
  if (!upgraded) {
    links.delete(id);
    link.close();
  }
  return upgraded;
};

// queued behind the upstream's open while it is still connecting
const forward = (link: WebSocket, data: Buffer | string): void => {
  // a Buffer may sit on a SharedArrayBuffer, which WebSocket.send refuses; copy it out
  const frame = typeof data === 'string' ? data : Uint8Array.from(data);
  if (link.readyState === WebSocket.CONNECTING) {
    link.addEventListener(
      'open',
      () => {
        link.send(frame);
      },
      { once: true },
    );
    return;
  }
  link.send(frame);
};

const pipe = (socket: Bun.ServerWebSocket<string>, link: WebSocket): void => {
  link.addEventListener('message', ({ data }: MessageEvent<ArrayBuffer | string>) => {
    socket.send(data);
  });
  for (const name of ['close', 'error']) {
    link.addEventListener(name, () => {
      socket.close();
    });
  }
};

const hear = (socket: Bun.ServerWebSocket<string>, data: Buffer | string): void => {
  const detail = frameOf(String(data));
  if (detail.name === 'hello' || detail.name === 'inspect') {
    answered(socket, detail);
    return;
  }
  const moved = matching(detail.name === 'open' ? born(detail) : detail.id).slice(0, 1);
  const outcome = moved[0] ? apply(moved[0], owner(detail)) : refused('no such thread');
  socket.send(outcome.error === undefined ? commit(socket, outcome, moved) : framed());
};

// a watcher's join: the backlog, each thread it was sent read
const attend = (socket: Bun.ServerWebSocket<string>): void => {
  watching.add(socket);
  const lines = unanswered();
  for (const [, line] of lines) {
    socket.send(line);
  }
  if (lines.length > 0) {
    commit(socket, { lines: [], receipts: [...new Set(lines.map(([thread]) => thread))] }, []);
  }
};

const greet = (socket: Bun.ServerWebSocket<string>): void => {
  socket.subscribe(socket.data);
  if (socket.data === routes.ws) {
    socket.send(framed());
  } else if (socket.data.startsWith(doorway)) {
    // the new wire's join: the page's state, then each change published to its channel, and nothing else
    socket.send(paged(socket.data.slice(doorway.length)));
  } else {
    attend(socket);
  }
};

/**
A `POST` the server takes itself: an agent's move on its route, or a write of `<hud-link-next>` on its own.
*/
const posted = async (
  request: Request,
  bun: Bun.Server<string>,
  pathname: string,
): Promise<Response | undefined> => {
  const route = agents.get(pathname);
  if (route) {
    return agent(bun, route, read(await request.text()));
  }
  return pathname === routes.link ? door(bun, await request.text()) : undefined;
};

const server = Bun.serve<string>({
  fetch: async (request, bun) => {
    if (!own(request, bun)) {
      return new Response('forbidden', { headers, status: 403 });
    }
    const url = new URL(request.url);
    const { pathname } = url;
    const isSocket = request.headers.get('upgrade') === 'websocket';
    if (channels.has(pathname) || (isSocket && (upstream || pathname === routes.link))) {
      return upgrade(request, url, bun) ? undefined : missing();
    }
    return (
      (await posted(request, bun, pathname)) ??
      (await shotFile(pathname)) ??
      pages[pathname]?.(url) ??
      framing(request) ??
      (upstream ? relay : serveFile)(request, url)
    );
  },
  hostname: '127.0.0.1',
  port: Number(option('port') ?? 8765),
  websocket: {
    close: (socket) => {
      links.get(socket.data)?.close();
      links.delete(socket.data);
      watching.delete(socket);
      tabs.delete(socket);
    },
    message: (socket, data) => {
      const link = links.get(socket.data);
      if (link) {
        forward(link, data);
        return;
      }
      // the new wire's socket only listens: its writes are POSTs
      if (!socket.data.startsWith(doorway)) {
        hear(socket, data);
      }
    },
    open: (socket) => {
      const link = links.get(socket.data);
      if (link) {
        pipe(socket, link);
        return;
      }
      greet(socket);
    },
  },
});

// a change under a watched dir reaches every browser as `{"reload": <path under that dir>}`
// file → path under its dir; a path's mtime and size at its last frame (both undefined gone): macOS echoes a write ~50 ms on, past the debounce, and an event leaving the file there is no change
const changed = new Map<string, string>();
const sent = new Map<string, string>();
const timer: { id?: Timer } = {};
const ignored = (directory: string, path: string): boolean =>
  path.split('/').some((part) => part.startsWith('.') || part === 'node_modules') ||
  [store, `${store}.bak`, `${store}.tmp`].includes(join(directory, path)) ||
  join(directory, path).startsWith(shots);
for (const directory of [
  upstream ? [] : [root],
  options('watch').map((path) => resolve(path)),
].flat()) {
  watch(directory, { recursive: true }, (_event, name) => {
    const path = String(name);
    if (ignored(directory, path)) {
      return;
    }

    changed.set(join(directory, path), path);
    clearTimeout(timer.id);
    timer.id = setTimeout(() => {
      for (const [file, reload] of changed) {
        const found = statSync(file, { throwIfNoEntry: false });
        const stamp = `${found?.mtimeMs}:${found?.size}`;
        if (sent.get(file) === stamp) {
          continue;
        }

        sent.set(file, stamp);
        server.publish(routes.ws, push({ reload }));
      }
      changed.clear();
    }, debounce);
  });
}

console.log(`${server.url.href} · watch ws://${server.hostname}:${server.port}${routes.watch}`);

export { server };
