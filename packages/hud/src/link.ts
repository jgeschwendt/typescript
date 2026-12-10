import { type Hud, type HudEvents, type Thread, gather, pointAt, resolve } from './index.js';
import { spell } from './anchor.js';
import { moves } from './mount.js';
import { apply, birth, migrate, owner, pinned, refused, wire } from './moves.js';
import { type Ask, type Detail, type Name, type Push, eventName, routes } from './protocol.js';

// a dropped socket retries after this many milliseconds
const retry = 1000;
const labelLength = 120;
// an inspect request without a point asks the middle of the element, in percent
const middle = 50;
const scroll = 'hud:scroll';
// the browser's own threads, one list for every page of the origin
const kept = 'hud:local';
// what a frame lacks until its event fills it
const blank = { id: '', page: '', selector: '', text: '', x: 0, y: 0 };

type Owner = HudEvents[Name];
// what the link holds: the server's last frame, the browser's own list, whether the socket is wanted (unset until the first look), the frame the page is in when a shell holds the layer, the socket and its retry
type Live = {
  frame: Thread[];
  held: Thread[];
  hud: Hud;
  on?: boolean;
  pane: HTMLIFrameElement | undefined;
  socket?: WebSocket | undefined;
  timer?: Timer;
};
const parse: (text: string) => Push = JSON.parse;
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
  const heading = [...element.ownerDocument.querySelectorAll('h1, h2, h3, h4, h5, h6')].findLast(
    (candidate) => candidate.compareDocumentPosition(element) === Node.DOCUMENT_POSITION_FOLLOWING,
  );
  return spell({ heading: heading && textOf(heading), label, tag: element.localName });
};

// an `open` frame's screenshot, as the store keeps it: its `image`
const shotOf = ({ shot }: Detail): { image?: string } =>
  shot === undefined ? {} : { image: shot };

const urlOf = ({ href }: HTMLLinkElement): URL => new URL(href);

/**
The window the page is in: the frame's when a shell holds the layer (and the frame shows a page of this origin), else the tab's own.
*/
const viewOf = ({ pane }: Live): typeof globalThis =>
  pane?.contentDocument?.defaultView ?? globalThis;

/**
The page's stylesheets re-fetched in place: those whose URL ends with `path`, or all of them when none does.
*/
const swap = (path: string, page: Document): void => {
  const links = [...page.querySelectorAll<HTMLLinkElement>('link[rel=stylesheet]')];
  const hits = links.filter((link) => urlOf(link).pathname.endsWith(`/${path}`));
  const swapped = hits.length > 0 ? hits : links;
  for (const link of swapped) {
    const url = urlOf(link);
    url.searchParams.set('hud', String(Date.now()));
    link.href = url.href;
  }
};

/**
A changed `path` under the watched dir: a stylesheet is swapped in place (JS state survives); anything else reloads the page, scroll kept: the frame alone under a shell, whose layer and half-typed words stay as they are.
*/
const reload = (path: string, view: typeof globalThis): void => {
  if (path.endsWith('.css')) {
    swap(path, view.document);
    return;
  }
  sessionStorage.setItem(scroll, String(view.scrollY));
  view.location.reload();
};

/**
The server's live `inspect` request: a `hud:context` on the element of `page` that `selector` names, at `x` and `y` percent of its box (the middle by default); the state attached, `{}` for none, or null when nothing matches.
*/
const inspect = (
  { request, selector, x = middle, y = middle }: Ask,
  socket: WebSocket,
  page: Document,
): void => {
  const element = resolve(selector, page);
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
    reload(frame.reload, viewOf(live));
  } else if ('inspect' in frame) {
    inspect(frame.inspect, socket, viewOf(live).document);
  } else {
    live.frame = frame;
    live.hud.threads = frame;
  }
};

/**
Tell the server which page the tab is on, once its socket is open: on connect, and as a framed page gives way to the next.
*/
const hello = ({ hud, socket }: Live): void => {
  if (socket?.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify({ name: 'hello', page: hud.page }));
  }
};

const connect = (live: Live): void => {
  const socket = new WebSocket(`ws://${location.host}${routes.ws}`);
  live.socket = socket;
  socket.addEventListener('open', () => {
    hello(live);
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
    detail.name === 'open'
      ? birth({ ...pinned(detail), id: crypto.randomUUID(), page: detail.page }, shotOf(detail))
      : undefined;
  const found = born ? undefined : live.held.find(({ id }) => id === detail.id);
  const thread = born ?? (found && migrate(found));
  const { error, gone = false } = thread ? apply(thread, owner(detail)) : refused('no such thread');
  if (thread && error === undefined) {
    const next = gone ? [] : [wire(thread)];
    live.held = [
      ...live.held.flatMap((other) => (other === found ? next : [other])),
      ...(born ? next : []),
    ];
  }
  store(live.held);
  live.hud.threads = live.held;
};

/**
The owner's `hud:<name>` event: over the open socket when linked to the server, into the browser's own list when local; cancelled when linked with no open socket, so the words stay in their box.
*/
const send = (live: Live, name: Name, event: CustomEvent<Owner>): void => {
  const { detail } = event;
  const element =
    'selector' in detail ? resolve(detail.selector, viewOf(live).document) : undefined;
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
The tab follows the page a shell's frame has just loaded: its title (kept as the page changes it), its address, so a reload of the tab lands on the same page, and the page the server is told the tab is on.
*/
const track = (live: Live): void => {
  const { document: page, location: at } = viewOf(live);
  const name = (): void => {
    document.title = page.title;
  };
  const titles = new MutationObserver(name);
  for (const title of page.querySelectorAll('title')) {
    titles.observe(title, { characterData: true, childList: true, subtree: true });
  }
  name();
  // a page with no address of its own (about:blank, a srcdoc) leaves the tab's as it was
  if (at.origin === location.origin) {
    history.replaceState(history.state, '', at.href);
  }
  hello(live);
};

/**
Link `hud` to the page's server, or to this browser alone. Served, the threads are the server's: the owner's moves go over its socket and its frames are drawn. Local (the owner's toggle, or a page no server serves) the socket is closed and not reopened, nothing is sent and nothing taken, and the owner's moves go through the same thread machine in the browser, the threads kept in `localStorage`; the two sets stay apart, so going back to the server shows its threads and local ones are never pushed. The layer's `link` state is the mode, and this follows it. Given the `pane` a shell shows the page in (the frame `hud` was mounted with), the page is the frame's: a reload reloads it alone and the tab tracks it.
*/
const link = (hud: Hud, host: Element | null, pane?: HTMLIFrameElement): void => {
  const live: Live = { frame: [], held: recall(), hud, pane };
  (pane ?? globalThis).addEventListener('load', () => {
    viewOf(live).scrollTo(0, Number(sessionStorage.getItem(scroll)));
    sessionStorage.removeItem(scroll);
  });
  pane?.addEventListener('load', () => {
    track(live);
  });
  host?.addEventListener(eventName('state'), () => {
    follow(live);
  });
  host?.addEventListener(eventName('threads'), ({ detail }) => {
    if (hud.link === 'server') {
      return;
    }
    live.held = detail.threads;
    store(live.held);
  });
  // heard on the host alone: the layer passes on to it what a page script dispatches on a framed page's own `<hud-link-old>`
  for (const name of moves satisfies readonly Name[]) {
    host?.addEventListener(eventName(name), (event) => {
      send(live, name, event);
    });
  }
  follow(live);
};

export { link };
