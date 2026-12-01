import { type SnapshotFrom, type StateValue, initialTransition, transition } from 'xstate';
import { type ThreadEvent, thread as machine } from './machines.js';
import type { Inspect, Message, Thread } from './mount.js';

type Stored = Thread & { context?: string };
// a browser's frames that are not thread events: its page on connect, the state it read for an inspect request (null: no such element)
type Answer =
  | { name: 'hello'; page: string }
  | { name: 'inspect'; request: string; state: Inspect | null };
type Reply = Inspect | null | undefined;
type Old = Omit<Stored, 'state'> & { state?: string };
type Name = 'anchor' | 'delete' | 'edit' | 'open' | 'read' | 'reopen' | 'reply' | 'resolve';
type Detail = Omit<Stored, 'messages' | 'state' | 'status'> & {
  index?: number;
  name: Name;
  text: string;
};
type Author = Message['author'];
// the words a move leaves in the thread, or false when the thread refuses it
type Effect = (thread: Stored, detail: Partial<Detail>, author: Author) => string | false;
// what happens to a thread: who moves it, by which machine events, and the name of its effect
type Move = { author: Author; detail?: Partial<Detail>; events: ThreadEvent[]; name: string };
type AgentType = 'agent.read' | 'agent.reply' | 'agent.resolve' | 'agent.status';
type Route = [name: string, type: AgentType, reads: boolean];
type Snapshot = SnapshotFrom<typeof machine>;
type Outcome = { error?: string; lines: string[]; receipts: Stored[] };

const { mkdirSync, renameSync, rmSync, watch, writeFileSync } = process.getBuiltinModule('node:fs');
const { dirname, join, resolve } = process.getBuiltinModule('node:path');

// a burst of file events becomes one frame per path after this many milliseconds
const debounce = 50;
const headers = { 'cache-control': 'no-store' };
const channels = new Set(['/__hud/watch', '/__hud/ws']);
const queued = 'open.waiting.queued';
const load: (text: string) => Old[] = JSON.parse;
const read: (text: string) => Detail = JSON.parse;
const frameOf: (text: string) => Answer | Detail = JSON.parse;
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
const shotUrl = /^\/__hud\/shot\/(?<id>[\w-]+)\.png$/u;
const pngData = /^data:image\/png;base64,(?<base64>[\w+/=]+)$/u;

/**
A dotted state id, `open.waiting.queued`, as the machine's state value, and back.
*/
const nest = ([head = '', ...rest]: string[]): StateValue =>
  rest.length === 0 ? head : { [head]: nest(rest) };
const dotted = (value: StateValue): string =>
  typeof value === 'string'
    ? value
    : Object.entries(value)
        .map(([key, inner]) => `${key}.${dotted(inner ?? '')}`)
        .join('.');

/**
A thread stored before it carried a state: resolved, the agent's move having passed (yours), or queued; the state once named `open.working` is `open.status`.
*/
const migrate = (thread: Old): Stored => ({
  ...thread,
  state:
    (thread.state === 'open.working' ? 'open.status' : thread.state) ??
    { agent: 'open.yours.read', resolved: 'resolved', user: queued }[
      thread.status === 'resolved' ? 'resolved' : (thread.messages.at(-1)?.author ?? 'user')
    ],
});
const threads: Stored[] = [];
try {
  threads.push(...load(await Bun.file(store).text()).map((thread) => migrate(thread)));
} catch {
  // missing or unreadable: no threads
}

const flat = (text = ''): string => text.replaceAll(/[\n\r]+/gu, ' ');
const short = ({ id }: Stored): string => id.slice(0, 8);
const said = (thread: Stored, message: Message): string =>
  `${message === thread.messages[0] ? `comment ${short(thread)} ${thread.page} ${flat(thread.context)}` : `reply ${short(thread)} ${thread.page}`} | ${flat(message.text)}`;
const unanswered = (): [Stored, string][] =>
  threads
    .filter(({ status }) => status === 'open')
    .flatMap((thread) =>
      thread.messages
        .slice(thread.messages.findLastIndex(({ author }) => author === 'agent') + 1)
        .map((message): [Stored, string] => [thread, said(thread, message)]),
    );
const matching = (id: string): Stored[] => threads.filter((thread) => thread.id.startsWith(id));

// who is listening on /__hud/watch: a user line they were sent is read
const watching = new Set<Bun.ServerWebSocket<string>>();
const now = (): string => {
  const date = new Date();
  return date.toISOString();
};
const quiet: Effect = () => '';
const reply: Effect = (thread, { text = '' }, author) => {
  const message = { at: now(), author, text };
  thread.messages.push(message);
  return author === 'user' ? said(thread, message) : '';
};
const effects: Record<string, Effect> = {
  anchor: (thread, { context, inspect }) => {
    Object.assign(thread, { context, inspect });
    return '';
  },
  edit: (thread, { index = -1, text = '' }) => {
    const message = thread.messages[index];
    if (message?.author !== 'user') {
      return false;
    }
    Object.assign(message, { edited: now(), text });
    return said(thread, message);
  },
  open: reply,
  reply,
};
const refused = (error: string): Outcome => ({ error, lines: [], receipts: [] });
const receipt: ThreadEvent = { type: 'agent.read' };
const reading: Move = { author: 'agent', events: [receipt], name: 'read' };
const aimOf = ({
  height,
  page,
  selector,
  width,
  x,
  y,
}: Stored): Pick<Thread, 'height' | 'page' | 'selector' | 'width' | 'x' | 'y'> => ({
  height,
  page,
  selector,
  width,
  x,
  y,
});

/**
The snapshot after each of `events` in turn, or why the machine does not take one: nothing changes unless all are.
*/
const run = (snapshot: Snapshot, [event, ...rest]: ThreadEvent[]): Snapshot | string => {
  if (!event) {
    return snapshot;
  }
  return snapshot.can(event)
    ? run(transition(machine, snapshot, event)[0], rest)
    : `${event.type} not taken in ${dotted(snapshot.value)}`;
};

/**
Put `thread` in the state the machine reached; a delete takes it out of the list.
*/
const settle = (thread: Stored, next: Snapshot, words: string): Outcome => {
  const state = dotted(next.value);
  const status = state === 'resolved' ? 'resolved' : 'open';
  const flipped = status !== thread.status;
  Object.assign(thread, next.context, { state, status });
  if (state === 'deleted') {
    threads.splice(threads.indexOf(thread), 1);
    rmSync(shotPath(thread.id), { force: true });
    return { lines: [`deleted ${short(thread)}`], receipts: [] };
  }
  return {
    lines: [words, ...(flipped ? [`status ${short(thread)} ${status}`] : [])].filter(Boolean),
    receipts: words ? [thread] : [],
  };
};

/**
Move `thread` through the thread machine and leave its effect's words in it; returns the watch lines, or the refusal.
*/
const apply = (thread: Stored, { author, detail = {}, events, name }: Move): Outcome => {
  const context = aimOf(thread);
  const value = nest(thread.state.split('.'));
  const next = run(machine.resolveState({ context, value }), events);
  if (typeof next === 'string') {
    return refused(next);
  }
  const effect = effects[name] ?? quiet;
  const words = effect(thread, detail, author);
  return words === false ? refused(`${name} refused`) : settle(thread, next, words);
};

/**
Persist, publish the threads to every browser and `lines` to every watcher, and mark `receipts` read by the agent when one is watching; returns the threads frame.
*/
const commit = (
  to: Bun.Server<string> | Bun.ServerWebSocket<string>,
  lines: string[],
  receipts: Stored[] = [],
): string => {
  const delivered = watching.size > 0 ? receipts : [];
  for (const thread of delivered) {
    apply(thread, reading);
  }
  const frame = JSON.stringify(threads);
  writeFileSync(`${store}.tmp`, JSON.stringify(threads, undefined, 1));
  renameSync(`${store}.tmp`, store);
  to.publish('/__hud/ws', frame);
  for (const line of lines) {
    to.publish('/__hud/watch', line);
  }
  return frame;
};

// the agent's moves: a reply or a resolve reads a queued comment first
const agents = new Map<string, Route>([
  ['/__hud/read', ['read', 'agent.read', false]],
  ['/__hud/reply', ['reply', 'agent.reply', true]],
  ['/__hud/resolve', ['resolve', 'agent.resolve', true]],
  ['/__hud/status', ['status', 'agent.status', false]],
]);

const agent = (bun: Bun.Server<string>, [name, type, reads]: Route, detail: Detail): Response => {
  const found = matching(detail.id);
  const [thread] = found;
  if (!thread || found.length > 1) {
    return Response.json(
      { error: `${found.length} threads match` },
      { headers, status: thread ? 409 : 404 },
    );
  }
  const events: ThreadEvent[] = [
    ...(reads && thread.state === queued ? [receipt] : []),
    type === 'agent.status' ? { text: detail.text, type } : { type },
  ];
  const { error, lines } = apply(thread, { author: 'agent', detail, events, name });
  if (error !== undefined) {
    return Response.json({ error }, { headers, status: 409 });
  }
  commit(bun, lines);
  return Response.json(thread, { headers });
};

const kinds = {
  delete: 'delete',
  edit: 'user.edit',
  open: 'user.reply',
  read: 'user.read',
  reopen: 'reopen',
  reply: 'user.reply',
  resolve: 'user.resolve',
} as const;

const missing = (): Response => new Response('not found', { headers, status: 404 });
const inject = (html: string): string =>
  html.replace(
    '</body>',
    '<hud></hud><script type="module" src="/__hud/client.js"></script></body>',
  );

/**
Fetch the request's path from the upstream with its method, redirects left to the browser; relay status, content-type and location, the layer injected into HTML.
*/
const relay = async ({ method }: Request, { pathname, search }: URL): Promise<Response> => {
  // dot-relative: a path opening `//` is a path, never a protocol-relative host
  const response = await fetch(new URL(`.${pathname}${search}`, upstream), {
    method,
    redirect: 'manual',
  });
  const relayed = new Headers(headers);
  for (const name of ['content-type', 'location']) {
    const value = response.headers.get(name);
    if (value !== null) {
      relayed.set(name, value);
    }
  }
  const html = relayed.get('content-type')?.startsWith('text/html') === true;
  return new Response(html ? inject(await response.text()) : response.body, {
    headers: relayed,
    status: response.status,
  });
};

/**
A user frame as the machine's event: a re-pin carries its aim, every other name is its own event.
*/
const eventOf = ({ height, name, selector, width, x, y }: Detail): ThreadEvent =>
  name === 'anchor'
    ? { height, selector, type: 'user.anchor', width, x, y }
    : { type: kinds[name] };

const bundle = async (): Promise<Response> => {
  const { outputs } = await Bun.build({ entrypoints: [`${import.meta.dir}/client.ts`] });
  return new Response(outputs[0], { headers });
};
const serveFile = async (pathname: string): Promise<Response> => {
  const file = Bun.file(join(root, pathname.endsWith('/') ? `${pathname}index.html` : pathname));
  if (!(await file.exists())) {
    return missing();
  }
  const body = file.type.startsWith('text/html') ? inject(await file.text()) : file;
  return new Response(body, { headers: { ...headers, 'content-type': file.type } });
};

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
  return { shot: `/__hud/shot/${id}.png` };
};

/**
A thread's screenshot from disk, 404 for any id that is not a thread's with one; the id's characters cannot name another path. A UUID's file never changes, so it caches for good.
*/
const shotFile = async (pathname: string): Promise<Response | undefined> => {
  const id = shotUrl.exec(pathname)?.groups?.['id'];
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

// the browsers on /__hud/ws that said their page, oldest first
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

const fail = (status: number, error: string): Response =>
  Response.json({ error }, { headers, status });

const number = (query: URLSearchParams, name: string): number | undefined =>
  query.has(name) ? Number(query.get(name)) : undefined;

/**
`GET /__hud/inspect?selector=&x=&y=&page=`: the live state of the element in the newest tab, on `page` when given.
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
  '/__hud/client.js': bundle,
  '/__hud/inspect': inspecting,
  '/__hud/threads': () => Response.json(threads, { headers }),
};

/**
A new thread from an `open` frame, born in the machine's first state; returns its id.
*/
const born = ({ context, height, inspect, page, selector, shot, width, x, y }: Detail): string => {
  const id = crypto.randomUUID();
  const [{ value }] = initialTransition(machine, { page, selector, x, y });
  threads.push({
    context,
    height,
    id,
    inspect,
    messages: [],
    page,
    selector,
    ...stash(id, shot),
    state: dotted(value),
    status: 'open',
    width,
    x,
    y,
  });
  return id;
};

const server = Bun.serve<string>({
  fetch: async (request, bun) => {
    const url = new URL(request.url);
    const { pathname } = url;
    const route = agents.get(pathname);
    const page = pages[pathname];
    if (channels.has(pathname)) {
      return bun.upgrade(request, { data: pathname }) ? undefined : missing();
    }
    if (route) {
      return agent(bun, route, read(await request.text()));
    }
    return (
      (await shotFile(pathname)) ??
      page?.(url) ??
      (upstream ? relay(request, url) : serveFile(pathname))
    );
  },
  hostname: '127.0.0.1',
  port: Number(option('port') ?? 8765),
  websocket: {
    close: (socket) => {
      watching.delete(socket);
      tabs.delete(socket);
    },
    message: (socket, data) => {
      const detail = frameOf(String(data));
      if (detail.name === 'hello' || detail.name === 'inspect') {
        answered(socket, detail);
        return;
      }
      const [thread] = matching(detail.name === 'open' ? born(detail) : detail.id);
      const events = [eventOf(detail)];
      const { error, lines, receipts } = thread
        ? apply(thread, { author: 'user', detail, events, name: detail.name })
        : refused('no such thread');
      socket.send(error === undefined ? commit(socket, lines, receipts) : JSON.stringify(threads));
    },
    open: (socket) => {
      socket.subscribe(socket.data);
      if (socket.data === '/__hud/ws') {
        socket.send(JSON.stringify(threads));
        return;
      }
      watching.add(socket);
      const lines = unanswered();
      for (const [, line] of lines) {
        socket.send(line);
      }
      if (lines.length > 0) {
        commit(socket, [], [...new Set(lines.map(([thread]) => thread))]);
      }
    },
  },
});

// a change under a watched dir reaches every browser as `{"reload": <path under that dir>}`
const changed = new Set<string>();
const timer: { id?: Timer } = {};
const ignored = (directory: string, path: string): boolean =>
  path.split('/').some((part) => part.startsWith('.') || part === 'node_modules') ||
  [store, `${store}.tmp`].includes(join(directory, path)) ||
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

    changed.add(path);
    clearTimeout(timer.id);
    timer.id = setTimeout(() => {
      for (const reload of changed) {
        server.publish('/__hud/ws', JSON.stringify({ reload }));
      }
      changed.clear();
    }, debounce);
  });
}

console.log(`${server.url.href} · watch ws://${server.hostname}:${server.port}/__hud/watch`);

export { server };
