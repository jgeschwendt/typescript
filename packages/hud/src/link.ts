import { type Hud, type HudEvents, type Thread, gather, pointAt, resolve } from './index.js';
import { type Detail, apply, birth, eventOf } from './moves.js';

// a dropped socket retries after this many milliseconds
const retry = 1000;
const labelLength = 120;
// an inspect request without a point asks the middle of the element, in percent
const middle = 50;
const scroll = 'hud:scroll';
// the browser's own threads, one list for every page of the origin
const kept = 'hud:local';
const names = ['anchor', 'delete', 'edit', 'open', 'read', 'reopen', 'reply', 'resolve'] as const;
// what a frame lacks until its event fills it
const blank = { id: '', page: '', selector: '', text: '', x: 0, y: 0 };

type Name = (typeof names)[number];
type Owner = HudEvents[Name];
type Ask = { request: string; selector: string; x?: number; y?: number };
// what the link holds: the server's last frame, the browser's own list, whether the socket is wanted (unset until the first look), the socket and its retry
type Live = {
  frame: Thread[];
  held: Thread[];
  hud: Hud;
  on?: boolean;
  socket?: WebSocket | undefined;
  timer?: Timer;
};
const parse: (text: string) => Thread[] | { inspect: Ask } | { reload: string } = JSON.parse;
// a missing item reads as the text `null`, which parses to null
const parseKept: (text: string) => Thread[] | null = JSON.parse;
const loadKept = (text: string | null): Thread[] => parseKept(text ?? 'null') ?? [];

const textOf = (node: Node): string => (node.textContent ?? '').trim().replaceAll(/\s+/gu, ' ');

/**
`element` for a text-only reader: its tag, its alt, aria-label or opening text, and the heading it sits under.
*/
const contextOf = (element: Element): string => {
  const label =
    element.getAttribute('alt') ??
    element.getAttribute('aria-label') ??
    textOf(element).slice(0, labelLength);
  const heading = [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')].findLast(
    (candidate) => candidate.compareDocumentPosition(element) === Node.DOCUMENT_POSITION_FOLLOWING,
  );
  return `${element.localName} "${label}"${heading ? ` · under "${textOf(heading)}"` : ''}`;
};

const shotOf = ({ shot }: Detail): Pick<Detail, 'shot'> => (shot === undefined ? {} : { shot });

const urlOf = ({ href }: HTMLLinkElement): URL => new URL(href);

/**
Stylesheets re-fetched in place: those whose URL ends with `path`, or all of them when none does.
*/
const swap = (path: string): void => {
  const links = [...document.querySelectorAll<HTMLLinkElement>('link[rel=stylesheet]')];
  const hits = links.filter((link) => urlOf(link).pathname.endsWith(`/${path}`));
  const swapped = hits.length > 0 ? hits : links;
  for (const link of swapped) {
    const url = urlOf(link);
    url.searchParams.set('hud', String(Date.now()));
    link.href = url.href;
  }
};

/**
A changed `path` under the watched dir: a stylesheet is swapped in place (JS state survives); anything else reloads the whole page, scroll kept.
*/
const reload = (path: string): void => {
  if (path.endsWith('.css')) {
    swap(path);
    return;
  }
  sessionStorage.setItem(scroll, String(scrollY));
  location.reload();
};

/**
The server's live `inspect` request: a `hud:context` on the element `selector` names, at `x` and `y` percent of its box (the middle by default); the state attached, `{}` for none, or null when nothing matches.
*/
const inspect = ({ request, selector, x = middle, y = middle }: Ask, socket: WebSocket): void => {
  const element = resolve(selector);
  // JSON null: the frame's way to say no element matched
  const state = element
    ? JSON.stringify(gather(element, pointAt(element, { x, y })) ?? {})
    : 'null';
  socket.send(`{"name":"inspect","request":${JSON.stringify(request)},"state":${state}}`);
};

/**
The browser's own threads, from the tab's storage: none when it holds nothing usable.
*/
const recall = (): Thread[] => {
  try {
    return loadKept(localStorage.getItem(kept));
  } catch {
    return [];
  }
};

const store = (threads: Thread[]): void => {
  try {
    localStorage.setItem(kept, JSON.stringify(threads));
  } catch {
    // storage full or refused: the list lives until the tab closes
  }
};

/**
The server's frames on `socket`: threads are drawn, a reload or an inspect request answered; a socket the link has let go is ignored.
*/
const heard = (live: Live, socket: WebSocket, data: unknown): void => {
  if (live.socket !== socket) {
    return;
  }
  const frame = parse(String(data));
  if ('reload' in frame) {
    reload(frame.reload);
  } else if ('inspect' in frame) {
    inspect(frame.inspect, socket);
  } else {
    live.frame = frame;
    live.hud.threads = frame;
  }
};

const connect = (live: Live): void => {
  const socket = new WebSocket(`ws://${location.host}/__hud/ws`);
  live.socket = socket;
  socket.addEventListener('open', () => {
    socket.send(JSON.stringify({ name: 'hello', page: live.hud.page }));
  });
  socket.addEventListener('message', ({ data }) => {
    heard(live, socket, data);
  });
  socket.addEventListener('close', () => {
    if (live.socket === socket) {
      live.timer = setTimeout(() => {
        connect(live);
      }, retry);
    }
  });
};

/**
The layer's `link` as the socket and the list: server, the socket up and the server's frame shown; else the socket shut for good and the browser's own list shown.
*/
const follow = (live: Live): void => {
  const server = live.hud.link === 'server';
  if (server === live.on) {
    return;
  }
  live.on = server;
  if (server) {
    live.hud.threads = live.frame;
    connect(live);
    return;
  }
  clearTimeout(live.timer);
  const { socket } = live;
  live.socket = undefined;
  socket?.close();
  live.hud.threads = live.held;
};

/**
The owner's move on the browser's own threads, through the thread machine as the server runs it; a refusal leaves the thread as it was.
*/
const move = (live: Live, detail: Detail): void => {
  const born =
    detail.name === 'open' ? birth(detail, crypto.randomUUID(), shotOf(detail)) : undefined;
  const thread = born ?? live.held.find(({ id }) => id === detail.id);
  const { gone = false } = thread
    ? apply(thread, { author: 'user', detail, events: [eventOf(detail)], name: detail.name })
    : {};
  live.held = [...live.held, ...(born ? [born] : [])].filter(
    (other) => !(gone && other === thread),
  );
  store(live.held);
  live.hud.threads = live.held;
};

/**
The owner's `hud:<name>` event: over the open socket when linked to the server, into the browser's own list when local; cancelled when linked with no open socket, so the words stay in their box.
*/
const send = (live: Live, name: Name, event: CustomEvent<Owner>): void => {
  const { detail } = event;
  const element = 'selector' in detail ? resolve(detail.selector) : undefined;
  const { hud } = live;
  const frame = { ...detail, context: element && contextOf(element), name, page: hud.page };
  if (hud.link !== 'server') {
    move(live, { ...blank, ...frame });
  } else if (live.socket?.readyState === WebSocket.OPEN) {
    live.socket.send(JSON.stringify(frame));
  } else {
    event.preventDefault();
  }
};

/**
Link `hud` to the page's server, or to this browser alone. Served, the threads are the server's: the owner's moves go over its socket and its frames are drawn. Local (the owner's toggle, or a page no server serves) the socket is closed and not reopened, nothing is sent and nothing taken, and the owner's moves go through the same thread machine in the browser, the threads kept in `localStorage`; the two sets stay apart, so going back to the server shows its threads and local ones are never pushed. The layer's `link` state is the mode, and this follows it.
*/
const link = (hud: Hud, host: Element | null): void => {
  addEventListener('load', () => {
    scrollTo(0, Number(sessionStorage.getItem(scroll)));
    sessionStorage.removeItem(scroll);
  });
  const live: Live = { frame: [], held: recall(), hud };
  host?.addEventListener('hud:state', () => {
    follow(live);
  });
  host?.addEventListener('hud:threads', ({ detail }) => {
    if (hud.link === 'server') {
      return;
    }
    live.held = detail.threads;
    store(live.held);
  });
  for (const name of names) {
    host?.addEventListener(`hud:${name}`, (event) => {
      send(live, name, event);
    });
  }
  follow(live);
};

export { link };
