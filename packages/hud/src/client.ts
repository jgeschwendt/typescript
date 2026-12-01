import { type Thread, gather, mount, pointAt, resolve } from './index.js';

// a dropped socket retries after this many milliseconds
const retry = 1000;
const labelLength = 120;
// an inspect request without a point asks the middle of the element, in percent
const middle = 50;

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

const scroll = 'hud:scroll';
addEventListener('load', () => {
  scrollTo(0, Number(sessionStorage.getItem(scroll)));
  sessionStorage.removeItem(scroll);
});

const urlOf = ({ href }: HTMLLinkElement): URL => new URL(href);

/**
A changed `path` under the watched dir: stylesheets whose URL ends with it are re-fetched in place (JS state survives); with none, or for anything else, all of them or the whole page, scroll kept.
*/
const reload = (path: string): void => {
  if (!path.endsWith('.css')) {
    sessionStorage.setItem(scroll, String(scrollY));
    location.reload();
    return;
  }
  const links = [...document.querySelectorAll<HTMLLinkElement>('link[rel=stylesheet]')];
  const hits = links.filter((link) => urlOf(link).pathname.endsWith(`/${path}`));
  const swapped = hits.length > 0 ? hits : links;
  for (const link of swapped) {
    const url = urlOf(link);
    url.searchParams.set('hud', String(Date.now()));
    link.href = url.href;
  }
};

const host = document.querySelector('hud');
const hud = mount({ host });
type Ask = { request: string; selector: string; x?: number; y?: number };
const parse: (text: string) => Thread[] | { inspect: Ask } | { reload: string } = JSON.parse;
const live: { socket?: WebSocket } = {};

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
const connect = (): void => {
  const socket = new WebSocket(`ws://${location.host}/__hud/ws`);
  live.socket = socket;
  socket.addEventListener('open', () => {
    socket.send(JSON.stringify({ name: 'hello', page: hud.page }));
  });
  socket.addEventListener('message', ({ data }) => {
    const frame = parse(String(data));
    if ('reload' in frame) {
      reload(frame.reload);
    } else if ('inspect' in frame) {
      inspect(frame.inspect, socket);
    } else {
      hud.threads = frame;
    }
  });
  socket.addEventListener('close', () => {
    setTimeout(connect, retry);
  });
};
connect();
// a frame goes only on an open socket: otherwise the event is cancelled and the words stay in their box
for (const name of [
  'anchor',
  'delete',
  'edit',
  'open',
  'read',
  'reopen',
  'reply',
  'resolve',
] as const) {
  host?.addEventListener(`hud:${name}`, (event) => {
    const { detail } = event;
    const element = 'selector' in detail ? resolve(detail.selector) : undefined;
    if (live.socket?.readyState === WebSocket.OPEN) {
      live.socket.send(
        JSON.stringify({ ...detail, context: element && contextOf(element), name, page: hud.page }),
      );
    } else {
      event.preventDefault();
    }
  });
}
