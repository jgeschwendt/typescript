import type { Event } from '@jlg/hud-link/thread';
import { type Write, isAgentRequest, isFrame, isWrite, parsed, pngData } from './guard.js';
import type { Inspect } from './mount.js';
import {
  type Move,
  type Old,
  type Outcome,
  type Stored,
  birth,
  kinds,
  migrate,
  opened,
  owner,
  pinned,
  queued,
  refused,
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
  token,
} from './protocol.js';

type Reply = Inspect | null | undefined;
// an agent's move: the effect it leaves (moves.ts; `reopen` none, a thread's `open` being its first message) and its event
type Route = [name: AgentMove | 'reopen', event: Event];

const { existsSync, mkdirSync, renameSync, rmSync, statSync, watch, writeFileSync } =
  process.getBuiltinModule('node:fs');
const { dirname, join, resolve } = process.getBuiltinModule('node:path');

// a burst of file events becomes one frame per path after this many milliseconds
const debounce = 50;
const headers = { 'cache-control': 'no-store' };
const channels = new Set<string>([routes.reload, routes.watch, routes.ws]);
const load: (text: string) => Old[] = JSON.parse;
// every frame a browser is sent is one of the protocol's
const push = (frame: Push): string => JSON.stringify(frame);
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
// the other origins whose pages may reach `<hud-link>`'s way in, each `--origin <url>`
const allowed = new Set(
  options('origin').map((url) => {
    const { origin } = new URL(url);
    return origin;
  }),
);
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

/**
The store's threads in the thread machine's fields and `<hud-link>`'s shape (moves.ts `migrate`). A store from before either (a thread in the old wire's shape, a message with no id), or one still holding the user's own receipt (`seen`), is rewritten at once, the file as it was kept beside it as `<store>.bak`, written once and never over an earlier copy.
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
What a watch is sent on connect, one line per open thread waiting on the agent, unread: the line that left it so, as stored, or with none (the agent opened it again, or a store from before the line was kept) that it is open.
*/
const backlog = (): WatchLine[] =>
  threads
    .filter((thread) => stateOf(thread) === queued)
    .map((thread) => thread.news ?? opened(thread));
const matching = (id: string): Stored[] => threads.filter((thread) => thread.id.startsWith(id));

/**
The watch's lock. A watch that connects with a token (`<routes.watch>?token=<its own>`) is the actor and holds the lock until its last socket drops; another token is refused meanwhile, and so is an agent's move that does not carry the holder's. A watch with no token observes: it hears the same lines and holds nothing.
*/
const lock = { held: 0, token: '' };
const watchway = `${routes.watch}?token=`;
const isLocked = (sent: string | null): boolean => lock.held > 0 && sent !== lock.token;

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

// the channel of `<hud-link>`'s sockets on `page`, a socket's data and its topic: the route and the page
const doorway = `${routes.link}?page=`;
const doorOf = (page: string): string => `${doorway}${page}`;
// the state frame of the new wire: the threads of `page`, as stored
const paged = (page: string): string =>
  JSON.stringify(threads.filter((thread) => thread.page === page));

/**
Persist what `outcome` left of the `moved` threads: publish the threads to every old browser, each changed thread, whole, to the new sockets on its page (the page's state for a deleted one) and the lines to every watch; returns the old wire's threads frame.
*/
const commit = (
  to: Bun.Server<string> | Bun.ServerWebSocket<string>,
  { gone, lines }: Outcome,
  moved: Stored[],
): string => {
  const frame = framed();
  save();
  to.publish(routes.ws, frame);
  for (const thread of moved) {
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
  [routes.move, ['move', 'agent.move']],
  [routes.open, ['reopen', 'agent.open']],
  [routes.read, ['read', 'agent.read']],
  [routes.reply, ['reply', 'agent.reply']],
  [routes.resolve, ['resolve', 'agent.resolve']],
  [routes.status, ['status', 'agent.status']],
]);

const fail = (status: number, error: string): Response =>
  Response.json({ error } satisfies Refusal, { headers, status });

/**
The agent's move of the thread `id` names: the thread after it, a read's with the `moved` it found and cleared; 404 or 409 when not exactly one thread matches, 409 when the machine refuses the move.
*/
const agent = (
  bun: Bun.Server<string>,
  [name, event]: Route,
  { context, id, left, text: words, top }: AgentRequest,
): Response => {
  const found = matching(id);
  const [thread] = found;
  if (!thread || found.length > 1) {
    return fail(thread ? 409 : 404, `${found.length} threads match`);
  }
  const { moved } = thread;
  const outcome = apply(thread, {
    author: 'agent',
    detail: { pin: context && { context, left, top }, text: words },
    event,
    name,
  });
  if (outcome.error !== undefined) {
    return fail(409, outcome.error);
  }
  commit(bun, outcome, [thread]);
  // the old wire answers a delete with the thread it deleted, said so in its `state`
  return Response.json(
    { ...wire(thread), moved, ...(outcome.gone === true && { state: 'deleted' }) },
    { headers },
  );
};

/**
The screenshot of an `open`, a PNG data URL, written beside the store, and its URL as the thread's `image`; none when the open has no PNG data URL.
*/
const stash = (id: string, data = ''): Pick<Stored, 'image'> => {
  const base64 = pngData.exec(data)?.groups?.['base64'];
  if (base64 === undefined) {
    return {};
  }
  mkdirSync(shots, { recursive: true });
  writeFileSync(shotPath(id), Buffer.from(base64, 'base64'));
  return { image: `${routes.shot}${id}.png` };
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
A write as the user's move: the machine event of its action, its message by place for an edit and by the page's id for a reply, its pin the context, the point and the page's `inspect` alone, an anchor's `inspect` replacing the thread's.
*/
const moveOf = (
  { action, context, inspect, left, message, text: words, top }: Write,
  index: number,
): Move => ({
  author: 'user',
  detail: { index, message, pin: { context, inspect, left, top }, text: words },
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
A write of `<hud-link>`, the JSON `body` of its `POST`, run through the thread machine as the user's, on the thread of its whole id or, an `open`, a new one under it, pinned at the point or the box it carries with the page's `inspect`, its `image` stashed beside the store as the old wire's screenshot is; answered by its status alone, 400 for a malformed one (guard.ts), which stores nothing, and 404 for one whose `page` is not its thread's: a thread that page does not hold.
*/
const door = (bun: Bun.Server<string>, body: string): Response => {
  const write = parsed(body);
  if (!isWrite(write)) {
    return answer(400);
  }
  const { action, context, height, id, image, inspect, left, message, page, top, width } = write;
  const held = threads.find((thread) => thread.id === id);
  const thread =
    held ??
    birth(
      { context, height, id, inspect, left, page, top, width },
      action === 'open' ? stash(id, image) : {},
    );
  const index = thread.messages.findIndex((found) => found.id === message);
  const status = thread.page === page ? unasked(action, held !== undefined, index) : 404;
  return answer(status ?? taken(bun, thread, moveOf(write, index)));
};

const missing = (): Response => new Response('not found', { headers, status: 404 });
// a page that loads hud itself: a `data-hud` script, beside its own element
const owned = /<script\b[^>]*\bdata-hud\b[^>]*><\/script>/u;
/**
Whether `--layer` asks for the old `<hud-link-old>` instead of `<hud-link>`, the default; any other value fails the start.
*/
const isOldLayer = (layer = option('layer')): boolean => {
  if (layer !== undefined && layer !== 'old') {
    throw new Error(`@jlg/hud: --layer takes old, not ${layer}`);
  }
  return layer === 'old';
};
const oldLayer = isOldLayer();
// `<hud-link>` on this server's door. A tab navigating to a page gets the shell, whose element frames that same URL and
// holds the reload socket; a page that loads hud itself (`data-hud`) keeps its own element, unframed, and the reload
// socket's changed path reloads it whole.
const client = `<script data-server="${routes.link}" src="${routes.script}" type="module"></script>`;
const shell = `<!doctype html><html><head><meta charset="utf-8"><meta name="color-scheme" content="light dark"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{height:100%;margin:0;overflow:hidden}</style></head><body><hud-link server="${routes.link}" shell></hud-link>${client}</body></html>`;
const reloader = `<script type="module">new WebSocket(new URL('${routes.reload}', location.href.replace(/^http/u, 'ws'))).addEventListener('message', () => location.reload());</script>`;
// `--layer old`: what a tab navigating to any page gets, the old layer alone, which frames that same URL under itself
// and outlives its reloads; a page that loads the old layer itself has its host marked served and the server's own
// build, or under the shell nothing, in its script's place
const oldClient = `<script type="module" src="${routes.client}"></script>`;
const oldShell = `<!doctype html><html><head><meta charset="utf-8"><meta name="color-scheme" content="light dark"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{height:100%;margin:0;overflow:hidden}iframe{border:0;display:block;height:100%;width:100%}</style></head><body><hud-link-old server shell></hud-link-old>${oldClient}</body></html>`;

/**
Under `--layer old`, the page with its `<hud-link-old server>`: for the shell's frame the element alone, where the page's scripts meet the layer above them; for a client that does not say what it loads the page for (no `Sec-Fetch-Dest`: curl, an old browser), the layer's script too, the page reloading whole as it did before the shell.
*/
const injectOld = (html: string, { headers: sent }: Request): string => {
  const script = sent.get('sec-fetch-dest') === 'iframe' ? '' : oldClient;
  return owned.test(html)
    ? html.replace(owned, () => script).replace(/<hud-link-old(?=[\s>])/u, '<hud-link-old server')
    : html.replace('</body>', () => `<hud-link-old server></hud-link-old>${script}</body>`);
};

/**
What a page's HTML becomes: for a tab's own navigation (`Sec-Fetch-Dest: document`, a `GET`) the shell in its place, but for a page that loads hud itself; for the shell's frame (`iframe`) the page alone, its own hud script dropped, no element and no script, the shell driving its reload; for anything else (a `data-hud` page navigated to, or no `Sec-Fetch-Dest`: curl, an old browser) the page with `<hud-link>`'s script, unless it loads hud itself, and the reload script. Under `--layer old`, `injectOld`.
*/
const inject = (html: string, request: Request): string => {
  if (oldLayer) {
    return injectOld(html, request);
  }
  const { headers: sent, method } = request;
  const destination = sent.get('sec-fetch-dest');
  const isOwned = owned.test(html);
  if (destination === 'iframe') {
    return html.replace(owned, '');
  }
  if (destination === 'document' && method === 'GET' && !isOwned) {
    return shell;
  }
  return html.replace('</body>', () => `${isOwned ? '' : client}${reloader}</body>`);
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
Whether a request came to this server from one of its own pages or from no page at all: its Host is the bound address or localhost on the listening port, and its Origin, when it carries one, is the same. Anything else is another site in the browser reaching for the threads: refused, but for a page of an allowed origin (`--origin`) at `<hud-link>`'s way in, its `POST`, its socket or its `GET` of `?pages`, which is that origin, the one its answer names.
*/
const own = (request: Request, bun: Bun.Server<string>): boolean | string => {
  const origins = new Set([bun.url.origin, bun.url.origin.replace('127.0.0.1', 'localhost')]);
  const { headers: sent, method, url } = request;
  const origin = sent.get('origin') ?? bun.url.origin;
  // a request with no Host has a bare path, no origin: refused
  const {
    origin: host,
    pathname,
    search,
  } = URL.parse(url) ?? { origin: '', pathname: '', search: '' };
  if (!origins.has(host) || origins.has(origin)) {
    return origins.has(host);
  }
  const isDoor =
    method === 'POST' ||
    sent.get('upgrade') === 'websocket' ||
    (method === 'GET' && search === '?pages');
  return pathname === routes.link && isDoor && allowed.has(origin) && origin;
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

const oldBundle = async (): Promise<Response> => {
  const { outputs } = await Bun.build({ entrypoints: [`${import.meta.dir}/client.ts`] });
  return new Response(outputs[0], { headers });
};
// `<hud-link>` for the browser, built from hud-link's source on each request, as the old layer is
const bundle = async (): Promise<Response> => {
  const { outputs } = await Bun.build({
    entrypoints: [Bun.resolveSync('@jlg/hud-link/link', import.meta.dir)],
    target: 'browser',
  });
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
Under `--layer old`, the old shell, for a tab's own navigation (`Sec-Fetch-Dest: document`, a GET): whatever the path holds, since the frame under it asks for the same URL and is told apart by that header, the upstream seeing one request and the same path.
*/
const framing = ({ headers: sent, method }: Request): Response | undefined =>
  oldLayer && method === 'GET' && sent.get('sec-fetch-dest') === 'document'
    ? new Response(oldShell, { headers: { ...headers, 'content-type': 'text/html;charset=utf-8' } })
    : undefined;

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
  return threads.some((thread) => thread.id === id && thread.image !== undefined) &&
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

/**
`GET <routes.link>?pages`: every page holding an open thread, `{ page, open, yours }` by page, `yours` those waiting on the user; no thread crosses. Any other `GET` of the way in is 404.
*/
const counted = ({ search }: URL): Response => {
  if (search !== '?pages') {
    return missing();
  }
  const open = threads.filter(({ status }) => status === 'open');
  const tally = Map.groupBy(open, ({ page }) => page);
  return Response.json(
    [...tally]
      .toSorted(([one], [two]) => one.localeCompare(two))
      .map(([page, held]) => ({
        open: held.length,
        page,
        yours: held.filter(({ turn }) => turn === 'user').length,
      })),
    { headers },
  );
};

const pages: Record<string, (url: URL) => Promise<Response> | Response> = {
  [routes.client]: oldBundle,
  [routes.inspect]: inspecting,
  [routes.script]: bundle,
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
Upgrade a hud channel under its path, `<hud-link>`'s under its path and page; any other upgrade (an upstream is set) opens the matching socket to the upstream, same path and search, the requested subprotocols and the Origin forwarded.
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

// the token a watch connects with, '' for an observer's (none, or an empty one) and for any other path
const actorOf = ({ pathname, searchParams }: URL): string =>
  pathname === routes.watch ? (searchParams.get('token') ?? '') : '';

// a hud channel's data, undefined for any other path: its path, `<hud-link>`'s with its page, an actor's watch
// with its token
const channelOf = (url: URL): string | undefined => {
  const { pathname, searchParams } = url;
  if (pathname === routes.link) {
    return doorOf(searchParams.get('page') ?? '');
  }
  if (actorOf(url) !== '') {
    return `${watchway}${actorOf(url)}`;
  }
  return channels.has(pathname) ? pathname : undefined;
};

/**
A hud channel's upgrade under `data`; an actor's watch takes the lock with it, held until its socket closes.
*/
const enter = (request: Request, bun: Bun.Server<string>, data: string): boolean => {
  const isUpgraded = bun.upgrade(request, { data });
  if (isUpgraded && data.startsWith(watchway)) {
    lock.held += 1;
    lock.token = data.slice(watchway.length);
  }
  return isUpgraded;
};

const upgrade = (request: Request, url: URL, bun: Bun.Server<string>): boolean => {
  const data = channelOf(url);
  if (data !== undefined) {
    return enter(request, bun, data);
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

/**
The owner's move from an old socket's frame, answered with the threads after it, or as they were when the thread is not held or the machine refuses it.
*/
const moving = (socket: Bun.ServerWebSocket<string>, detail: Detail): void => {
  const moved = matching(detail.name === 'open' ? born(detail) : detail.id).slice(0, 1);
  const outcome = moved[0] ? apply(moved[0], owner(detail)) : refused('no such thread');
  socket.send(outcome.error === undefined ? commit(socket, outcome, moved) : framed());
};

// an old socket's frame; a malformed one (guard.ts) is refused as a move the machine refuses is, nothing stored
const hear = (socket: Bun.ServerWebSocket<string>, data: Buffer | string): void => {
  const detail = parsed(String(data));
  if (!isFrame(detail)) {
    socket.send(framed());
  } else if (detail.name === 'hello' || detail.name === 'inspect') {
    answered(socket, detail);
  } else {
    moving(socket, detail);
  }
};

// what a channel's socket is sent on its join, ahead of what is published to it: the old wire's every thread, the new
// wire's page's state, a watch's backlog, a reload socket's nothing
const greeting = (data: string): string[] => {
  if (data === routes.ws) {
    return [framed()];
  }
  if (data.startsWith(doorway)) {
    return [paged(data.slice(doorway.length))];
  }
  return data.startsWith(routes.watch) ? backlog() : [];
};

const greet = (socket: Bun.ServerWebSocket<string>): void => {
  // an actor's watch hears what every watch does
  socket.subscribe(socket.data.startsWith(watchway) ? routes.watch : socket.data);
  for (const frame of greeting(socket.data)) {
    socket.send(frame);
  }
};

const locked = (): Response => fail(409, 'the lock is held');

/**
A channel's upgrade answered: nothing once upgraded, 409 for a second actor while the lock is held, else 404.
*/
const admit = (request: Request, url: URL, bun: Bun.Server<string>): Response | undefined => {
  if (actorOf(url) !== '' && isLocked(actorOf(url))) {
    return locked();
  }
  return upgrade(request, url, bun) ? undefined : missing();
};

/**
A write of `<hud-link>` answered (`door`), to a page of an allowed origin, `cors`, by its name.
*/
const answerTo = (cors: boolean | string, response: Response): Response => {
  if (typeof cors === 'string') {
    response.headers.set('access-control-allow-origin', cors);
    response.headers.set('vary', 'Origin');
  }
  return response;
};

// an agent's body on its route, moved; 400 for a malformed one (guard.ts), which moves nothing
const asked = (bun: Bun.Server<string>, route: Route, body: string): Response => {
  const request = parsed(body);
  return isAgentRequest(request, route[0])
    ? agent(bun, route, request)
    : fail(400, 'malformed body');
};

/**
A `POST` the server takes itself: an agent's move on its route, 409 while the watch's lock is another's, or a write of `<hud-link>` on its own.
*/
const posted = async (
  request: Request,
  bun: Bun.Server<string>,
  cors: boolean | string,
): Promise<Response | undefined> => {
  const { pathname } = new URL(request.url);
  const route = agents.get(pathname);
  if (route) {
    return isLocked(request.headers.get(token))
      ? locked()
      : asked(bun, route, await request.text());
  }
  return pathname === routes.link && request.method === 'POST'
    ? answerTo(cors, door(bun, await request.text()))
    : undefined;
};

const server = Bun.serve<string>({
  fetch: async (request, bun) => {
    const cors = own(request, bun);
    if (cors === false) {
      return new Response('forbidden', { headers, status: 403 });
    }
    const url = new URL(request.url);
    const { pathname } = url;
    const isSocket = request.headers.get('upgrade') === 'websocket';
    if (channels.has(pathname) || (isSocket && (upstream || pathname === routes.link))) {
      return admit(request, url, bun);
    }
    return (
      (await posted(request, bun, cors)) ??
      (pathname === routes.link ? answerTo(cors, counted(url)) : undefined) ??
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
      lock.held -= Number(socket.data.startsWith(watchway));
      tabs.delete(socket);
    },
    message: (socket, data) => {
      const link = links.get(socket.data);
      if (link) {
        forward(link, data);
        return;
      }
      // the old wire's socket alone takes frames: the new wire's writes are POSTs, and a watch or a reload socket
      // only listens
      if (socket.data === routes.ws) {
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

// a change under a watched dir reaches every browser as `{"reload": <path under that dir>}` on the old socket, and as
// that path alone, plain text, on the reload socket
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
        server.publish(routes.reload, reload);
        server.publish(routes.ws, push({ reload }));
      }
      changed.clear();
    }, debounce);
  });
}

console.log(`${server.url.href} · watch ws://${server.hostname}:${server.port}${routes.watch}`);

export { server };
