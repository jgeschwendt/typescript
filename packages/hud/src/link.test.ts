import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { afterAll, afterEach, beforeAll, beforeEach, expect, spyOn, test } from 'bun:test';
import { type Hud, type HudEvents, type Thread, mount } from './index.js';
import { link } from './link.js';

type Listener = (event: { data?: string }) => void;
const sockets: Socket[] = [];
const mounted: Hud[] = [];
const live = 1;
const parseNames: (text: string) => { name: string } = JSON.parse;
const parseThreads: (text: string) => Thread[] = JSON.parse;

/**
A recorded socket: the link's listeners, what it sent, and moves for the test to make it open, say or close.
*/
class Socket {
  public readyState = 0;
  public readonly sent: string[] = [];
  public readonly url: string;
  private readonly heard = new Map<string, Listener[]>();
  public constructor(url: string) {
    this.url = url;
    sockets.push(this);
  }
  public addEventListener(type: string, listener: Listener): void {
    this.heard.set(type, [...(this.heard.get(type) ?? []), listener]);
  }
  public close(): void {
    this.readyState = 3;
    this.fire('close');
  }
  public open(): void {
    this.readyState = live;
    this.fire('open');
  }
  public say(data: string): void {
    this.fire('message', { data });
  }
  public send(data: string): void {
    this.sent.push(data);
  }
  private fire(type: string, event: { data?: string } = {}): void {
    const listeners = this.heard.get(type) ?? [];
    for (const listener of listeners) {
      listener(event);
    }
  }
}

beforeAll(() => {
  // a shell's frame is a real one, its page a srcdoc whose stylesheet is never fetched
  GlobalRegistrator.register({
    settings: { enableIframePageLoading: true, handleDisabledFileLoadingAsSuccess: true },
    url: 'http://localhost/',
  });
  Object.assign(Socket, { OPEN: live });
  Object.assign(globalThis, { WebSocket: Socket });
});
afterAll(async () => {
  await GlobalRegistrator.unregister();
});
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  sockets.length = 0;
  const parser = new DOMParser();
  const page = '<h1 id="top">Top</h1><p>text</p><hud-link-old></hud-link-old>';
  document.body.replaceChildren(...parser.parseFromString(page, 'text/html').body.childNodes);
});
afterEach(() => {
  for (const hud of mounted.splice(0)) {
    hud.destroy();
  }
});

const host = (): Element => document.querySelector('hud-link-old')!;
/**
A reload: the layer gone, and a new page's <hud-link-old> without the old page's listeners.
*/
const reload = (): void => {
  mounted.pop()!.destroy();
  host().replaceWith(document.createElement('hud-link-old'));
};
const blankShot = async (): Promise<string> => {
  await Bun.sleep(0);
  return '';
};
const up = (served: boolean): Hud => {
  const hud = mount({ served, shoot: blankShot });
  mounted.push(hud);
  link(hud, host());
  return hud;
};
const send = <Name extends keyof HudEvents>(name: Name, detail: HudEvents[Name]): boolean =>
  host().dispatchEvent(
    new CustomEvent(`hud:${name}`, { bubbles: true, cancelable: true, composed: true, detail }),
  );
const view = (hud: Hud): unknown[] =>
  hud.threads.map(({ id, messages, state }) => [
    id.length,
    state,
    messages.map(({ text }) => text),
  ]);
const saved = (): Thread[] => parseThreads(localStorage.getItem('hud:local') ?? '[]');
const toggle = (): void => {
  host().querySelector('div')!.shadowRoot!.querySelector<HTMLElement>('#link > button')!.click();
};
const pick = (hud: Hud): string => hud.threads[0]!.id;

test('with no server a page is local at once: moves run through the thread machine, are kept, and survive a reload; no socket opens', () => {
  const announced: number[] = [];
  host().addEventListener('hud:threads', ({ detail }) => {
    announced.push(detail.threads.length);
  });
  const hud = up(false);
  expect(hud.link).toBe('static');
  send('open', { selector: '#top', text: 'first', x: 1, y: 2 });
  const [thread] = hud.threads;
  expect(thread).toMatchObject({
    context: 'h1 "Top"',
    page: '/',
    state: 'open.waiting.queued',
    status: 'open',
  });
  const id = pick(hud);
  // the agent's page-side moves, as a page script sends them
  for (const detail of [
    { id, type: 'read' },
    { id, text: 'planning it', type: 'status' },
    { id, text: 'done', type: 'reply' },
  ] as const) {
    expect(send('agent', detail)).toBe(true);
  }
  expect(view(hud)).toEqual([[36, 'open.yours.unread', ['first', 'done']]]);
  expect(saved().map(({ state }) => state)).toEqual(['open.yours.unread']);
  send('read', { id });
  send('edit', { id, index: 0, text: 'first, edited' });
  send('anchor', { id, selector: 'p', x: 5, y: 6 });
  send('reply', { id, text: 'more' });
  expect(view(hud)).toEqual([[36, 'open.waiting.queued', ['first, edited', 'done', 'more']]]);
  expect(hud.threads[0]).toMatchObject({ context: 'p "text" · under "Top"', selector: 'p' });
  expect(hud.threads[0]!.messages[0]!.edited).toBeString();
  // a refused move changes nothing: the agent's message is not the owner's to edit
  send('edit', { id, index: 1, text: 'x' });
  send('reply', { id: 'unknown', text: 'x' });
  // opening a resolved thread hands it to the agent, unread
  send('resolve', { id });
  send('reopen', { id });
  expect(view(hud)).toEqual([[36, 'open.waiting.queued', ['first, edited', 'done', 'more']]]);
  expect(announced.at(-1)).toBe(1);
  // a reload restores the browser's own threads
  reload();
  const reloaded = up(false);
  expect(view(reloaded)).toEqual(view(hud));
  send('delete', { id });
  expect([reloaded.threads, saved()]).toEqual([[], []]);
  expect(sockets).toEqual([]);
});

test('a screenshot rides the local comment as it rides the open frame', () => {
  const hud = up(false);
  send('open', { selector: '#top', shot: 'data:image/png;base64,AA==', text: 'a', x: 1, y: 2 });
  expect(hud.threads[0]!.shot).toBe('data:image/png;base64,AA==');
});

test('served, the owner moves go over the socket; going local closes it for good and keeps the sets apart; coming back shows the server again', async () => {
  const hud = up(true);
  expect(hud.link).toBe('server');
  const [first] = sockets;
  // no open socket: the move is cancelled and the words stay in their box
  expect(send('open', { selector: '#top', text: 'early', x: 1, y: 2 })).toBe(false);
  first!.open();
  // a layer move that leaves the link as it was leaves the socket
  hud.select('');
  expect(sockets).toHaveLength(1);
  expect(JSON.parse(first!.sent[0]!)).toEqual({ name: 'hello', page: '/' });
  expect(send('open', { selector: '#top', text: 'sent', x: 1, y: 2 })).toBe(true);
  expect(JSON.parse(first!.sent[1]!)).toMatchObject({
    context: 'h1 "Top"',
    name: 'open',
    page: '/',
    text: 'sent',
  });
  expect(hud.threads).toEqual([]);
  const remote: Thread = {
    id: 'remote-1',
    messages: [{ at: '2026-12-01T00:00:00Z', author: 'user', text: 'server side' }],
    page: '/',
    selector: '#top',
    state: 'open.waiting.queued',
    status: 'open',
    x: 1,
    y: 2,
  };
  first!.say(JSON.stringify([remote]));
  expect(hud.threads).toEqual([remote]);
  expect(saved()).toEqual([]);
  // a dropped socket is retried after a second
  first!.close();
  await Bun.sleep(1100);
  expect(sockets).toHaveLength(2);
  const second = sockets[1]!;
  second.open();
  // the toggle: the socket shuts and its late frames are ignored
  toggle();
  expect([hud.link, second.readyState, hud.threads]).toEqual(['local', 3, []]);
  second.say(JSON.stringify([remote, { ...remote, id: 'remote-2' }]));
  expect(hud.threads).toEqual([]);
  // local moves stay in the browser: nothing reaches the closed socket, the server's set is untouched
  const sent = second.sent.length;
  expect(send('open', { selector: '#top', text: 'mine', x: 1, y: 2 })).toBe(true);
  expect([hud.threads.map((thread) => thread.messages[0]!.text), second.sent.length]).toEqual([
    ['mine'],
    sent,
  ]);
  expect(saved()).toHaveLength(1);
  // a drop while local is not retried, nor is one pending at the toggle
  await Bun.sleep(1100);
  expect(sockets).toHaveLength(2);
  // back: the server's last frame returns, local threads are not pushed, the hello is all it hears
  toggle();
  expect([hud.link, hud.threads, sockets]).toEqual([
    'server',
    [remote],
    [...sockets.slice(0, 2), sockets[2]!],
  ]);
  sockets[2]!.open();
  expect(sockets[2]!.sent.map((text) => parseNames(text).name)).toEqual(['hello']);
  sockets[2]!.say(JSON.stringify([{ ...remote, id: 'remote-3' }]));
  expect(hud.threads.map(({ id }) => id)).toEqual(['remote-3']);
  expect(saved()).toHaveLength(1);
}, 10_000);

test('a drop pending its retry when the owner goes local never reconnects', async () => {
  const hud = up(true);
  sockets[0]!.close();
  toggle();
  expect(hud.link).toBe('local');
  await Bun.sleep(1100);
  expect(sockets).toHaveLength(1);
}, 10_000);

test('a persisted local choice on a served page opens no socket until the toggle', () => {
  up(true);
  toggle();
  reload();
  sockets.length = 0;
  const hud = up(true);
  expect([hud.link, sockets.length]).toEqual(['local', 0]);
  toggle();
  expect([hud.link, sockets.length]).toEqual(['server', 1]);
});

test('unusable storage is no threads, and a full one keeps the list for the tab alone', () => {
  localStorage.setItem('hud:local', 'not json');
  const hud = up(false);
  expect(hud.threads).toEqual([]);
  const real = localStorage;
  const full = {
    getItem: (name: string): string | null => real.getItem(name),
    setItem: (): void => {
      throw new Error('quota');
    },
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: full });
  send('open', { selector: '#top', text: 'a', x: 1, y: 2 });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: real });
  expect([hud.threads.length, saved()]).toEqual([1, []]);
});

const sheet =
  '<title>One</title><h1 id="top">Top</h1><link rel="stylesheet" href="http://localhost/page.css"><hud-link-old server></hud-link-old>';

/**
Load `html` into `pane` as its next page.
*/
const turn = async (pane: HTMLIFrameElement, html: string): Promise<Document> => {
  const { promise, resolve } = Promise.withResolvers<Event>();
  pane.addEventListener('load', resolve, { once: true });
  Object.assign(pane, { srcdoc: html });
  document.body.append(pane);
  await promise;
  return pane.contentDocument!;
};

test('under a shell the page is the frame’s: the tab takes its title and tells the server its page, a reload reloads the frame alone, css swaps in it', async () => {
  const pane = document.createElement('iframe');
  const hud = mount({ frame: pane, served: true, shoot: blankShot });
  mounted.push(hud);
  link(hud, host(), pane);
  const socket = sockets[0]!;
  // the first page is there before the socket opens: nothing is told yet, and a srcdoc has no address for the tab to take
  const page = await turn(pane, sheet);
  expect([socket.sent, document.title, location.href]).toEqual([[], 'One', 'http://localhost/']);
  socket.open();
  page.querySelector('title')!.textContent = 'Two';
  await Bun.sleep(0);
  expect(document.title).toBe('Two');
  // the owner's move and the server's inspect both name an element of the frame
  page.querySelector('h1')!.addEventListener('hud:context', ({ detail }) => {
    detail.attach({ probe: 1 });
  });
  send('open', { selector: '#top', text: 'sent', x: 1, y: 2 });
  socket.say('{"inspect":{"request":"r","selector":"h1"}}');
  socket.say('{"reload":"page.css"}');
  expect(page.querySelector('link')!.href).toContain('page.css?hud=');
  // anything else reloads the frame, never the tab, its scroll kept for the page that comes back
  const [inner, outer] = [pane.contentWindow!.location, location].map((place) =>
    spyOn(place, 'reload').mockReturnValue(),
  );
  pane.contentWindow!.scrollTo(0, 42);
  socket.say('{"reload":"index.html"}');
  expect([
    inner!.mock.calls.length,
    outer!.mock.calls.length,
    sessionStorage.getItem('hud:scroll'),
  ]).toEqual([1, 0, '42']);
  const next = await turn(pane, sheet.replace('One', 'Next'));
  expect([
    next.defaultView!.scrollY,
    sessionStorage.getItem('hud:scroll') ?? 'none',
    document.title,
  ]).toEqual([42, 'none', 'Next']);
  expect(socket.sent.map((text) => parseNames(text))).toMatchObject([
    { name: 'hello', page: 'srcdoc' },
    { context: 'h1 "Top"', name: 'open', page: 'srcdoc', selector: '#top' },
    { name: 'inspect', request: 'r', state: { probe: 1 } },
    { name: 'hello', page: 'srcdoc' },
  ]);
  outer!.mockRestore();
});

/**
The names of the frames `socket` was sent since the last look.
*/
const moves = (socket: Socket): string[] =>
  socket.sent.splice(0).map((text) => parseNames(text).name);
/**
A page script's event on `port`, as plain as a page writes it; false when it was cancelled.
*/
const said = (port: Element, name: string, detail: unknown): boolean =>
  port.dispatchEvent(new CustomEvent(name, { cancelable: true, detail }));

test('an owner’s move a page script dispatches on its <hud-link-old> is sent once, framed or not, and the layer’s own once', async () => {
  const open = { selector: '#top', text: 'from the page', x: 1, y: 2 };
  // no shell: the page's element is the host
  up(true);
  sockets[0]!.open();
  expect([said(host(), 'hud:open', open), moves(sockets[0]!)]).toEqual([true, ['hello', 'open']]);
  reload();
  // a shell: the page's element is the frame's own
  const pane = document.createElement('iframe');
  const hud = mount({ frame: pane, served: true, shoot: blankShot });
  mounted.push(hud);
  link(hud, host(), pane);
  const socket = sockets.at(-1)!;
  const page = await turn(pane, sheet);
  const port = page.querySelector('hud-link-old')!;
  // no open socket: the page's move is cancelled where it was dispatched
  expect([said(port, 'hud:open', open), moves(socket)]).toEqual([false, []]);
  socket.open();
  expect([
    said(port, 'hud:open', open),
    said(port, 'hud:reply', { id: 'a', text: 'more' }),
    said(port, 'hud:edit', { id: 'a', index: 0, text: 'else' }),
    moves(socket),
  ]).toEqual([true, true, true, ['hello', 'open', 'reply', 'edit']]);
  // the layer's own move, which it dispatches on both elements, is sent once too
  const messages = [{ at: '2026-12-01T00:00:00Z', author: 'user', text: open.text }];
  socket.say(
    JSON.stringify([
      { ...open, id: 'a', messages, page: 'srcdoc', state: 'open.waiting.queued', status: 'open' },
    ]),
  );
  const shadow = host().querySelector('div')!.shadowRoot!;
  shadow.querySelector<HTMLElement>('button[data-status]')!.click();
  shadow.querySelector<HTMLElement>('[aria-label="Resolve"]')!.click();
  expect(moves(socket)).toEqual(['resolve']);
});
