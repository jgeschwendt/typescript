import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test';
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
  GlobalRegistrator.register({ url: 'http://localhost/' });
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
  const page = '<h1 id="top">Top</h1><p>text</p><hud-link></hud-link>';
  document.body.replaceChildren(...parser.parseFromString(page, 'text/html').body.childNodes);
});
afterEach(() => {
  for (const hud of mounted.splice(0)) {
    hud.destroy();
  }
});

const host = (): Element => document.querySelector('hud-link')!;
/**
A reload: the layer gone, and a new page's <hud-link> without the old page's listeners.
*/
const reload = (): void => {
  mounted.pop()!.destroy();
  host().replaceWith(document.createElement('hud-link'));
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
  // the agent's page-side moves, as the figure's panel sends them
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
  send('resolve', { id });
  send('reopen', { id });
  expect(view(hud)).toEqual([[36, 'open.yours.unread', ['first, edited', 'done', 'more']]]);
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
