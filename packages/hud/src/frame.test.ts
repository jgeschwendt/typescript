import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { afterAll, beforeEach, expect, spyOn, test } from 'bun:test';
import type { HudLink as Link, Thread, View } from './link.js';

// the test server answers with Bun's own Response: happy-dom's, which replaces the global, is not one to Bun
const { Response: BUN_RESPONSE } = globalThis;

/**
The pages the test server frames: each with a title, a lead paragraph and the stylesheet a reload swaps.
*/
const sheet = (title: string): string =>
  `<html><head><title>${title}</title><link href="/site.css" rel="stylesheet"><link href="/other.css" rel="stylesheet"></head><body><h1>${title}</h1><p id="lead">words</p></body></html>`;

/**
Every write the element posted, its body parsed.
*/
const posted: Record<string, unknown>[] = [];
const parse: (text: string) => Record<string, unknown> = JSON.parse;
const site = Bun.serve({
  fetch: async (request) => {
    const { pathname, search } = new URL(request.url);
    if (request.method === 'POST') {
      posted.push(parse(await request.text()));
      return new BUN_RESPONSE(null, { status: 204 });
    }
    if (search === '?pages') {
      return new BUN_RESPONSE(JSON.stringify([{ open: 1, page: '/two.html', yours: 0 }]), {
        headers: { 'content-type': 'application/json' },
      });
    }
    const title = pathname.slice(1).replace('.html', '');
    return new BUN_RESPONSE(pathname.endsWith('.css') ? '' : sheet(title), {
      headers: { 'content-type': pathname.endsWith('.css') ? 'text/css' : 'text/html' },
    });
  },
  port: 0,
});
const base = site.url.href;

GlobalRegistrator.register({
  settings: {
    disableJavaScriptFileLoading: true,
    enableIframePageLoading: true,
    handleDisabledFileLoadingAsSuccess: true,
  },
  url: `${base}one.html`,
});

/**
The server's sockets as the element opens them: each one's URL, and the frames the test sends on it.
*/
const sockets: Socket[] = [];
class Socket extends EventTarget {
  public readonly url: string;

  public constructor(url: URL) {
    super();
    this.url = url.href;
    sockets.push(this);
  }

  public close(): void {
    this.dispatchEvent(new Event('shut'));
  }
}
Object.assign(globalThis, { WebSocket: Socket });

const hud = await import('./link.js');
const { mount, tag } = hud;
const { css } = await import('./style.js');
// defined, as the shell's script defines it, before the shell's element is made
customElements.define(tag, hud.HudLink);

afterAll(async () => {
  document.body.replaceChildren();
  await site.stop(true);
  await GlobalRegistrator.unregister();
});
beforeEach(() => {
  document.body.replaceChildren();
  history.replaceState(null, '', `${base}one.html`);
  posted.length = 0;
  sessionStorage.clear();
});

const until = async (isDone: () => boolean): Promise<void> => {
  if (isDone()) {
    return;
  }
  await new Promise((done) => {
    setTimeout(done, 5);
  });
  await until(isDone);
};

/**
The next page the element shows.
*/
const shown = async (element: Link): Promise<View> => {
  await new Promise((done) => {
    element.addEventListener('view', done, { once: true });
  });
  return element.view;
};

/**
A shell's element, as the server's shell document holds it, and the first page its frame loads.
*/
const shell = async (): Promise<[Link, View]> => {
  const element = document.createElement(tag);
  element.setAttribute('server', '/hud');
  element.setAttribute('shell', '');
  const loaded = shown(element);
  document.body.append(element);
  return [element, await loaded];
};

/**
The last socket the element opened on `path`, the server's `/hud` or its `/reload`.
*/
const socketOn = (path: string): Socket =>
  sockets.findLast(({ url }) => URL.parse(url)?.pathname === path)!;

/**
The page the last thread socket was opened for.
*/
const pageOf = (): string | null => {
  const url = new URL(socketOn('/hud').url);
  return url.searchParams.get('page');
};

const say = (socket: Socket, data: unknown): void => {
  socket.dispatchEvent(
    new MessageEvent('message', { data: typeof data === 'string' ? data : JSON.stringify(data) }),
  );
};

/**
A thread on the framed page's lead paragraph, waiting on the agent.
*/
const onLead: Thread = {
  context: { label: '', selector: '#lead', tag: '' },
  id: 'a',
  messages: [{ at: '2020-01-01T00:00:00.000Z', author: 'user', id: 'a', text: 'here' }],
  read: false,
  status: 'open',
  turn: 'agent',
};

const box = (element: Element, rect: DOMRect): void => {
  element.getBoundingClientRect = (): DOMRect => rect;
};

const pointer = (type: string, target: EventTarget, [clientX, clientY]: number[]): void => {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX, clientY }));
};

test("unframed, the element's view is its own document and window, with no frame", () => {
  const element = mount({ server: '/hud' });
  expect([element.view.document, element.view.window, element.view.frame]).toEqual([
    document,
    globalThis,
    undefined,
  ]);
  expect(element.shadowRoot!.querySelector('iframe')).toBeNull();
});

test("with `shell`, the element frames the tab's own URL first in its shadow root, and the frame's page is its view: the frame's document, window and frame", async () => {
  const [element, view] = await shell();
  const frame = element.shadowRoot!.firstElementChild;
  expect(frame).toBeInstanceOf(HTMLIFrameElement);
  expect([
    view.frame === frame,
    view.document === view.frame!.contentDocument,
    Object.is(view.window, view.frame!.contentWindow),
  ]).toEqual([true, true, true]);
  expect([view.frame!.src, view.window.location.pathname]).toEqual([
    `${base}one.html`,
    '/one.html',
  ]);
});

test("each load of the frame is a new page: what the last one attached ends, the socket's `?page=` and every write's `page` follow the frame's path, and the tab takes its address and title", async () => {
  const [element, first] = await shell();
  expect(document.title).toBe('one');
  expect(pageOf()).toBe('/one.html');
  expect(socketOn('/reload').url.startsWith('ws:')).toBe(true);
  const next = shown(element);
  first.frame!.src = `${base}two.html`;
  const second = await next;
  expect([first.signal.aborted, second.signal.aborted]).toEqual([true, false]);
  expect([location.pathname, document.title]).toEqual(['/two.html', 'two']);
  expect(pageOf()).toBe('/two.html');
  await element.open(second.document.querySelector('#lead')!, 'there');
  expect(posted).toMatchObject([{ action: 'open', page: '/two.html', text: 'there' }]);
  second.document.title = 'renamed';
  await until(() => document.title === 'renamed');
});

test("framed, the pins sit over the frame, offset by its box, and a pin's drag is heard in the frame and around it alike, re-pinning its thread to the frame's element under the pointer", async () => {
  const [element, view] = await shell();
  const lead = view.document.querySelector('#lead')!;
  box(view.frame!, new DOMRect(10, 20, 500, 400));
  box(lead, new DOMRect(5, 5, 100, 20));
  say(socketOn('/hud'), [onLead]);
  const layer = element.shadowRoot!.querySelector<HTMLElement>('#pins')!;
  const pin = layer.querySelector<HTMLButtonElement>('button[data-id="a"]')!;
  expect([pin.style.left, pin.style.top, layer.style.inset]).toEqual([
    '65px',
    '35px',
    '20px auto auto 10px',
  ]);
  view.document.elementFromPoint = (): Element => lead;
  pointer('pointerdown', pin, [65, 35]);
  pointer('pointermove', document, [75, 45]);
  pointer('pointermove', view.document, [80, 30]);
  expect([pin.style.left, pin.style.top]).toEqual(['90px', '50px']);
  pointer('pointerup', view.document, [80, 30]);
  await until(() => posted.length > 0);
  expect(posted).toMatchObject([
    { action: 'anchor', id: 'a', left: 75, page: '/one.html', top: 100 },
  ]);
});

test("framed, the picker hears the frame's document: a click aims at the frame's element, its `hud:context` dispatched there with the place in the frame's viewport; a box is painted from the frame's view", async () => {
  const [element, view] = await shell();
  const lead = view.document.querySelector('#lead')!;
  box(view.frame!, new DOMRect(10, 20, 500, 400));
  box(lead, new DOMRect(0, 0, 100, 20));
  const asked: unknown[] = [];
  lead.addEventListener('hud:context', (event) => {
    asked.push(Reflect.get(event, 'detail'));
  });
  // the shell's own element is not the page's
  element.compose(document.body);
  expect(element.shadowRoot!.querySelector('#compose')).toBeNull();
  element.pick();
  // a press around the frame aims at nothing of the page
  pointer('pointerdown', document.body, [30, 30]);
  view.document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  view.document.dispatchEvent(new KeyboardEvent('keydown', { key: 'c' }));
  lead.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 50, clientY: 10 }));
  expect(asked).toMatchObject([{ point: { left: 50, top: 10 } }]);
  expect(element.shadowRoot!.querySelector('#compose')?.isConnected).toBe(true);
  view.document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  const painted: unknown[] = [];
  element.shoot = async (rect, options): Promise<string> => {
    painted.push(rect, options);
    await Promise.resolve();
    return 'data:image/png;base64,AA==';
  };
  element.pick();
  pointer('pointerdown', lead, [10, 2]);
  pointer('pointermove', view.document, [60, 18]);
  pointer('pointerup', view.document, [60, 18]);
  expect(painted).toEqual([{ height: 16, left: 10, top: 2, width: 50 }, { window: view.window }]);
});

test('framed, the rail docks beside the frame: open, the frame takes the width the rail leaves, or the height above its bottom sheet on a narrow screen; shut or popped out, the whole width', async () => {
  const win = new Window();
  Reflect.set(globalThis, 'documentPictureInPicture', {
    requestWindow: async (): Promise<Window> => {
      await Promise.resolve();
      return win;
    },
  });
  const [element, view] = await shell();
  expect(view.frame!.dataset).toMatchObject({ rail: 'open' });
  element.shadowRoot!.querySelector<HTMLButtonElement>('[aria-label="pop out"]')!.click();
  await until(() => element.shadowRoot!.querySelector('#rail') === null);
  expect(view.frame!.dataset).toMatchObject({ rail: 'shut' });
  Reflect.deleteProperty(globalThis, 'documentPictureInPicture');
  win.dispatchEvent(new Event('pagehide'));
  expect(view.frame!.dataset).toMatchObject({ rail: 'open' });
  element.shadowRoot!.querySelector<HTMLButtonElement>('[aria-label="Close the rail"]')!.click();
  expect(view.frame!.dataset).toMatchObject({ rail: 'shut' });
  expect(css).toContain('#frame[data-rail="open"] { width: calc(100% - 380px); }');
  expect(css).toContain('#frame[data-rail="open"] { height: calc(100% - 42vh); width: 100%; }');
});

test("framed, Escape pressed in the frame closes the popover, and the rail's foot goes to another page in the frame, the shell and its panel staying", async () => {
  const [element, view] = await shell();
  say(socketOn('/hud'), [onLead]);
  element.selected = 'a';
  const popover = element.shadowRoot!.querySelector<HTMLElement>('#popover')!;
  expect(popover.hidden).toBe(false);
  view.document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  expect(popover.hidden).toBe(true);
  const link = await new Promise<HTMLAnchorElement>((done) => {
    const check = (): void => {
      const found = element.shadowRoot!.querySelector<HTMLAnchorElement>('#rail .page');
      if (found) {
        done(found);
      } else {
        setTimeout(check, 5);
      }
    };
    check();
  });
  const rail = element.shadowRoot!.querySelector('#rail');
  const next = shown(element);
  link.click();
  const { window: page } = await next;
  expect(page.location.pathname).toBe('/two.html');
  expect([location.pathname, element.shadowRoot!.querySelector('#rail') === rail]).toEqual([
    '/two.html',
    true,
  ]);
});

test('under the shell a change on the reload socket reloads the frame alone, its scroll kept for its next load, or swaps the changed stylesheet in place; a change before the frame has a page reloads nothing', async () => {
  const element = document.createElement(tag);
  element.setAttribute('server', '/hud');
  element.setAttribute('shell', '');
  const loaded = shown(element);
  document.body.append(element);
  // the frame has not loaded: nothing to reload
  say(socketOn('/reload'), 'one.html');
  const view = await loaded;
  const reloaded = spyOn(view.window.location, 'reload').mockReturnValue();
  const whole = spyOn(location, 'reload').mockReturnValue();
  view.window.scrollTo(0, 40);
  say(socketOn('/reload'), 'one.html');
  expect([reloaded.mock.calls.length, whole.mock.calls.length]).toEqual([1, 0]);
  expect(sessionStorage.getItem('hud:scroll')).toBe('40');
  const [named, other] = view.document.querySelectorAll<HTMLLinkElement>('link');
  say(socketOn('/reload'), 'site.css');
  expect([named!.href.includes('?hud='), other!.href.includes('?hud=')]).toEqual([true, false]);
  say(socketOn('/reload'), 'gone.css');
  expect(other!.href.includes('?hud=')).toBe(true);
  // the next load takes the kept scroll and forgets it
  const next = shown(element);
  view.frame!.src = `${base}two.html`;
  const later = await next;
  expect([sessionStorage.getItem('hud:scroll'), later.window.scrollY]).toEqual([null, 40]);
  whole.mockRestore();
});

test("a frame showing another origin's page shows nothing until it comes back: no view, no picker", async () => {
  const [element, view] = await shell();
  const { frame } = view;
  Object.defineProperty(frame, 'contentDocument', { configurable: true, value: null });
  frame!.dispatchEvent(new Event('load'));
  expect(view.signal.aborted).toBe(true);
  expect(element.shadowRoot!.querySelector('#pins')).toBeNull();
  element.pick();
  Reflect.deleteProperty(frame!, 'contentDocument');
  const back = shown(element);
  frame!.dispatchEvent(new Event('load'));
  const { signal } = await back;
  expect(signal.aborted).toBe(false);
});

test('a shell leaving the document takes its frame along; connected again, it frames the page anew', async () => {
  const [element, view] = await shell();
  element.remove();
  expect([view.signal.aborted, view.frame!.isConnected]).toEqual([true, false]);
  const again = shown(element);
  document.body.append(element);
  const next = await again;
  expect(next.frame).not.toBe(view.frame);
  expect(next.window.location.pathname).toBe('/one.html');
});
