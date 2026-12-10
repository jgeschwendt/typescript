// hud on this page, whoever runs it: `link` the page's `<hud-link>`, `hud` the module it was built from, whose own
// helpers find a thread's element and draw its pin, `isSample` whether its threads are the samples. Served by hud's
// review server, the page is framed by the server's shell, and the element there holds this page's threads from the
// server's store (fetched with no frame, the server puts its element on the page itself). On a static host there is no
// hud server: the page mounts hud-link from its own build on a fake server in the page, on a host of its own, holding
// the sample threads of docs/data/hud-samples.json; every write lands there, and a fake agent answers a word with a
// status, then a reply.
import { load } from './library.js';

const FAKE_HOST = 'hud.example.test';
const MINUTE = 60_000;
// the fake agent reads and posts its status this long after a word, and replies this long after
const STATUS_AFTER = 900;
const REPLY_AFTER = 2600;
const NO_CONTENT = 204;
const NOT_FOUND = 404;
const { WebSocket: realSocket, fetch: realFetch } = globalThis;

/**
The document of the page framing this one, when it is same-origin: at the top, this page's own; under another origin's frame, unreadable, also this page's own.
*/
const framing = () => {
  try {
    return globalThis.parent.document;
  } catch {
    return globalThis.document;
  }
};

const isoAgo = (minutes) => {
  const date = new Date(Date.now() - minutes * MINUTE);
  return date.toISOString();
};
const word = (author, text) => ({ at: isoAgo(0), author, id: crypto.randomUUID(), text });
const hostOf = (url) => URL.parse(String(url), globalThis.location.href)?.hostname;

/**
A sample as the server stores a thread: on this page, each message dated `ago` minutes back, the opening one under the thread's id.
*/
const stored = ({ messages, ...thread }) => ({
  ...thread,
  messages: messages.map(({ ago, author, text }, index) => ({
    at: isoAgo(ago),
    author,
    id: index === 0 ? thread.id : `${thread.id}-${index}`,
    text,
  })),
  page: globalThis.location.pathname,
});

/**
The fake server's state: its threads, its sockets, and `tell`, which changes a thread and sends it to every socket.
*/
const server = { sockets: new Set(), threads: new Map() };
const send = (frame) => {
  const data = JSON.stringify(frame);
  for (const socket of server.sockets) {
    socket.dispatchEvent(new MessageEvent('message', { data }));
  }
};
const tell = (id, change) => {
  const thread = server.threads.get(id);
  if (!thread) {
    return;
  }
  server.threads.set(id, { ...thread, ...change(thread) });
  send(server.threads.get(id));
};

/**
The fake agent: it reads and posts a status, then replies, and the turn is the user's.
*/
const answer = (id) => {
  setTimeout(() => tell(id, () => ({ activity: 'reading it', read: true })), STATUS_AFTER);
  setTimeout(
    () =>
      tell(id, ({ messages }) => ({
        activity: undefined,
        messages: [...messages, word('agent', 'sample: done on the page')],
        read: false,
        turn: 'user',
      })),
    REPLY_AFTER,
  );
};

/**
A word from the user: the thread waits on the agent, unread, and the fake agent answers it.
*/
const spoken = ({ id }) => {
  answer(id);
  return { read: false, status: 'open', turn: 'agent' };
};

/**
Each write on a thread the server holds, as hud's server runs it: what it changes.
*/
const writes = {
  anchor: (_thread, { context, inspect, left, top }) => ({ context, inspect, left, top }),
  edit: (thread, { message, text }) => ({
    ...spoken(thread),
    messages: thread.messages.map((each) =>
      each.id === message ? { ...each, edited: isoAgo(0), text } : each,
    ),
  }),
  read: () => ({ read: true }),
  reopen: (thread) => spoken(thread),
  reply: (thread, { message, text }) => ({
    ...spoken(thread),
    messages: [...thread.messages, { ...word('user', text), id: message }],
  }),
  resolve: () => ({ activity: undefined, status: 'resolved' }),
};

/**
An `open`: a thread under the id the page made, at the point or the box it was aimed at, with a box's image and the page's inspect kept as sent.
*/
const open = ({ id, page, text, ...aim }) => {
  const messages = [{ at: isoAgo(0), author: 'user', id, text }];
  server.threads.set(id, {
    ...aim,
    id,
    messages,
    page,
    read: false,
    status: 'open',
    turn: 'agent',
  });
  send(server.threads.get(id));
  answer(id);
};

/**
One `POST`, answered 204 once taken, or 404 for a thread the server does not hold.
*/
const take = ({ action, id, ...fields }) => {
  if (action === 'open') {
    open({ id, ...fields });
  } else if (action === 'delete' && server.threads.delete(id)) {
    send(server.threads.values().toArray());
  } else if (Object.hasOwn(writes, action) && server.threads.has(id)) {
    tell(id, (thread) => writes[action](thread, fields));
  } else {
    return new Response(undefined, { status: NOT_FOUND });
  }
  return new Response(undefined, { status: NO_CONTENT });
};

/**
The rail's foot: the server's count of its pages, this one alone.
*/
const pages = () => {
  const live = server.threads
    .values()
    .filter(({ status }) => status === 'open')
    .toArray();
  const yours = live.filter(({ turn }) => turn === 'user').length;
  return Response.json([{ open: live.length, page: globalThis.location.pathname, yours }]);
};

/**
The fake server's socket: accepted once the element listens, its first frame the page's state.
*/
class Socket extends EventTarget {
  constructor() {
    super();
    server.sockets.add(this);
    queueMicrotask(() => {
      const data = JSON.stringify(server.threads.values().toArray());
      this.dispatchEvent(new Event('open'));
      this.dispatchEvent(new MessageEvent('message', { data }));
    });
  }

  close() {
    server.sockets.delete(this);
  }
}

/**
Fake the server at `FAKE_HOST`, the samples its threads: only that host's sockets and requests; every other stays as it was.
*/
const fake = async () => {
  const samples = await load('hud-samples.json');
  for (const sample of samples) {
    server.threads.set(sample.id, stored(sample));
  }
  Object.assign(globalThis, {
    WebSocket: new Proxy(realSocket, {
      construct: (real, [url, ...rest]) =>
        hostOf(url) === FAKE_HOST ? new Socket() : Reflect.construct(real, [url, ...rest]),
    }),
    fetch: (input, init) => {
      if (hostOf(input.url ?? input) !== FAKE_HOST) {
        return realFetch(input, init);
      }
      return Promise.resolve(init?.body === undefined ? pages() : take(JSON.parse(init.body)));
    },
  });
};

/**
The page's element and its module: the review server's, or one mounted here on the fake server.
*/
const host = async () => {
  if (globalThis.document.readyState === 'loading') {
    await new Promise((done) => {
      globalThis.document.addEventListener('DOMContentLoaded', done, { once: true });
    });
  }
  const served =
    globalThis.document.querySelector('hud-link') ?? framing().querySelector('hud-link');
  const build = new URL('hud-link/build/link.js', globalThis.document.baseURI);
  if (served) {
    const script = served.ownerDocument.querySelector('script[data-server][src]');
    return { hud: await import(script?.src ?? build.href), isSample: false, link: served };
  }
  await fake();
  const hud = await import(build.href);
  return { hud, isSample: true, link: hud.mount({ server: `wss://${FAKE_HOST}/hud` }) };
};

const { hud, isSample, link } = await host();

export { hud, isSample, link };
