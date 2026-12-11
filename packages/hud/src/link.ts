import type { Aim, Point } from './anchor.js';
import { contextOf } from './context.js';
import { inspectOf } from './inspect.js';
import { panel } from './panel.js';
import { picker } from './picker.js';
import { pins } from './pins.js';
import { paint } from './shot.js';
import { css } from './style.js';
import type { View } from './view.js';

/**
What a page attaches to a comment through `hud:context`: a JSON object, a canvas figure's camera, view and picked object say, for the agent to read.
*/
type Inspect = Record<string, unknown>;

/**
What a new thread opens with: its `aim` on the element, and what rides beside it, a box's `image` (a PNG data URL of the box as the page looked) and the `inspect` the page attached through `hud:context`.
*/
type Opening = Aim & { image?: string | undefined; inspect?: Inspect | undefined };

/**
The tag hud's host answers to: a valid custom element name, so the element can be defined and own its shadow root.
*/
const tag = 'hud-link';

/**
The boundary's one leak inward closed: selectors never cross a shadow root, but inherited properties do (a page's font, colour, spacing), so the host resets every property to its initial value and hud starts from nothing. One sheet, shared by every element.
*/
const reset = new CSSStyleSheet();
reset.replaceSync(':host { all: initial; }');

/**
hud's own rules, after the reset: the theme and each component's look. One sheet, shared by every element.
*/
const sheet = new CSSStyleSheet();
sheet.replaceSync(css);

/**
A thread as the server sends it: whole, keyed by `id`; every other field is the server's.
*/
type Thread = Readonly<Record<string, unknown> & { id: string }>;

/**
Whether a frame's value is a thread: an object with a string `id`.
*/
const isThread = (value: unknown): value is Thread =>
  typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'string';

/**
Another page as the server counts it: its path, how many of its threads are open, and how many of those wait on the user (`yours`). No thread of it crosses.
*/
type Page = Readonly<{ open: number; page: string; yours: number }>;

/**
Whether a counted page is one: a string `page` and numbers `open` and `yours`.
*/
const isPage = (value: unknown): value is Page =>
  typeof value === 'object' &&
  value !== null &&
  typeof Reflect.get(value, 'page') === 'string' &&
  ['open', 'yours'].every((key) => typeof Reflect.get(value, key) === 'number');

/**
The first retry's wait, in milliseconds.
*/
const first = 250;

/**
The longest wait between retries, in milliseconds.
*/
const longest = 30_000;

/**
The wait before the next try after `tries` failed ones: doubling from a quarter second, never over thirty.
*/
const backoff = (tries: number): number => Math.min(first * 2 ** tries, longest);

/**
Hold a socket on `url` until `signal` aborts, handing `take` each frame's text; a closed socket reopens after its backoff, counted from zero again once a socket has opened. A retry due after the abort finds it and stops.
*/
const connect = (url: URL, signal: AbortSignal, take: (data: string) => void): void => {
  const attempt = (tries: number): void => {
    if (signal.aborted) {
      return;
    }
    const socket = new WebSocket(url);
    const close = (): void => {
      socket.close();
    };
    let failed = tries;
    signal.addEventListener('abort', close, { once: true });
    socket.addEventListener('open', () => {
      failed = 0;
    });
    socket.addEventListener('message', ({ data }: MessageEvent<string>) => {
      take(data);
    });
    socket.addEventListener('close', () => {
      signal.removeEventListener('abort', close);
      setTimeout(() => {
        attempt(failed + 1);
      }, backoff(failed));
    });
  };
  attempt(0);
};

/**
The element's own document as the page, living on `signal`.
*/
const ownView = (signal: AbortSignal): View => ({
  document,
  frame: undefined,
  signal,
  window: globalThis,
});

/**
Where the tab keeps the framed page's scroll across a reload the reload socket asked for.
*/
const scrollKey = 'hud:scroll';

/**
The page's stylesheets fetched again in place, its state kept: those whose URL ends with `path`, or all of them when none does.
*/
const swap = ({ document: page }: View, path: string): void => {
  const links = [...page.querySelectorAll<HTMLLinkElement>('link[rel=stylesheet]')];
  const hits = links.filter(({ href }) => URL.parse(href)?.pathname.endsWith(`/${path}`) === true);
  const swapped = hits.length > 0 ? hits : links;
  for (const link of swapped) {
    const url = new URL(link.href);
    url.searchParams.set('hud', String(Date.now()));
    link.href = url.href;
  }
};

/**
A change the shell's reload socket names, under the frame: a stylesheet is swapped in place; anything else reloads the framed page alone, its scroll kept for its next load. The shell, the panel and a comment being typed stay. Nothing is framed yet, or the frame shows another origin: nothing to reload.
*/
const reload = (view: View, path: string): void => {
  if (!view.frame || view.signal.aborted) {
    return;
  }
  if (path.endsWith('.css')) {
    swap(view, path);
    return;
  }
  sessionStorage.setItem(scrollKey, String(view.window.scrollY));
  view.window.location.reload();
};

/**
The framed page takes the scroll a reload kept for it, once.
*/
const rescroll = ({ window: framed }: View): void => {
  const kept = sessionStorage.getItem(scrollKey);
  if (kept === null) {
    return;
  }
  sessionStorage.removeItem(scrollKey);
  framed.scrollTo(0, Number(kept));
};

/**
The tab follows the framed page as it loads: its address, so reloading the tab lands on the same page (one with no address of its own, about:blank or a srcdoc, leaves the tab's as it was), its title, kept as the page changes it, and the scroll a reload kept.
*/
const track = (view: View): void => {
  const { document: page, signal, window: framed } = view;
  if (framed.location.origin === location.origin) {
    history.replaceState(history.state, '', framed.location.href);
  }
  const name = (): void => {
    document.title = page.title;
  };
  const titles = new MutationObserver(name);
  // the whole page, not its head: a title the page adds or changes anywhere is the tab's
  titles.observe(page.documentElement, { characterData: true, childList: true, subtree: true });
  signal.addEventListener('abort', () => {
    titles.disconnect();
  });
  name();
  rescroll(view);
};

/**
`<hud-link>`, hud's host on the page. It owns an open shadow root, so the page's CSS stays out, and marks each connection with a `signal` that is aborted when the element leaves the document: whatever hud attaches lives exactly one connection. `server` on the element is the URL of the hud server the page talks to, whichever runs it; while connected, the element holds that server's threads for the page. With `shell`, the element's document is a shell around the page: the element frames the tab's own URL, and each load of the frame is the page, its `view`.
*/
class HudLink extends HTMLElement {
  public static readonly observedAttributes = ['server'];

  /**
  What paints a box comment's `image` as the box is released: the page painter by default (`shot.ts`); a test, which cannot paint, sets its own.
  */
  public shoot = paint;

  #hovered: string | undefined;
  #life = new AbortController();
  // the page shown now, aborted as the frame loads the next
  #load = new AbortController();
  // the page the socket was opened for, none while it is shut
  #path: string | undefined;
  // this page's picker, none while the element is out of the document or shows no page
  #picker: ReturnType<typeof picker> | undefined;
  #resolved = false;
  // open, so the platform's own shadowRoot is how hud reaches it
  readonly #root = this.attachShadow({ mode: 'open' });
  #selected: string | undefined;
  #socket = new AbortController();
  #threads: ReadonlyMap<string, Thread> = new Map();
  #view: View;

  public constructor() {
    super();
    this.#root.adoptedStyleSheets = [reset, sheet];
    // out of the document until connected: an upgrade's attributes open no socket before its connect does
    this.#life.abort();
    this.#view = ownView(this.#life.signal);
  }

  /**
  The id of the thread the pointer is on, a pin's or whatever else shows it; `undefined` for none. Set by the pin under the pointer and by any component that shows a thread, and announced by a `hovered` event when it changes.
  */
  public get hovered(): string | undefined {
    return this.#hovered;
  }

  public set hovered(id: string | undefined) {
    if (id === this.#hovered) {
      return;
    }
    this.#hovered = id;
    this.dispatchEvent(new Event('hovered'));
  }

  /**
  Whether resolved threads are shown: off, a resolved thread has no pin. Announced by a `resolved` event when it changes.
  */
  public get resolved(): boolean {
    return this.#resolved;
  }

  public set resolved(isShown: boolean) {
    if (isShown === this.#resolved) {
      return;
    }
    this.#resolved = isShown;
    this.dispatchEvent(new Event('resolved'));
  }

  /**
  The id of the selected thread, `undefined` for none. Set by a click on a pin and by any component that opens a thread, and announced by a `selected` event when it changes.
  */
  public get selected(): string | undefined {
    return this.#selected;
  }

  public set selected(id: string | undefined) {
    if (id === this.#selected) {
      return;
    }
    this.#selected = id;
    this.dispatchEvent(new Event('selected'));
  }

  /**
  Aborted while the element is out of the document; a fresh one on every connection.
  */
  public get signal(): AbortSignal {
    return this.#life.signal;
  }

  /**
  The page's threads by id, as the server last sent them; replaced whole, never changed in place, and announced by a `threads` event.
  */
  public get threads(): ReadonlyMap<string, Thread> {
    return this.#threads;
  }

  /**
  The page hud works on, which every component reads instead of the global `document` and `window`: the element's own document, or with `shell` the frame's, its document, window and frame, and the `signal` that ends it as the frame loads the next page. Announced by a `view` event when the frame loads one.
  */
  public get view(): View {
    return this.#view;
  }

  /**
  The hud server's URL, read live from the `server` attribute: resolved against the page, so a relative value is the page's own host and an empty one the page itself; `undefined` with no attribute or one that is no URL.
  */
  public get server(): URL | undefined {
    const value = this.getAttribute('server');
    return value === null ? undefined : (URL.parse(value, document.baseURI) ?? undefined);
  }

  /**
  Move the thread `id` to `point` on `element`, its `left` and `top` each a percent of the box, posting the element's context and, as `inspect`, what the page attaches through a `hud:context` on it there, which replaces the thread's: the server answers with the thread, whole, on its new anchor.
  */
  public async anchor(id: string, element: Element, point: Readonly<Point>): Promise<void> {
    const inspect = inspectOf(element, point);
    await this.#post('anchor', { context: contextOf(element), id, inspect, ...point });
  }

  /**
  Aim a point comment at `element`, at `point` on it, each side a percent of its box, the centre without one, and open compose there, as a click while picking would; where an open thread of the page is already anchored on that element, that thread is `selected` instead. An element of hud's own or out of the document is ignored, as is any while the element itself is out of the document, a press is held or a comment is being composed.
  */
  public compose(element: Element, point?: Readonly<Point>): void {
    this.#picker?.compose(element, point);
  }

  /**
  Delete the thread `id`: the server answers with the page's state, which no longer holds it.
  */
  public async delete(id: string): Promise<void> {
    await this.#post('delete', { id });
  }

  /**
  Edit the message `message` of the thread `id` to say `text` (the thread's opening message has the thread's id): the server answers with the thread, whole, edited.
  */
  public async edit(id: string, message: string, text: string): Promise<void> {
    await this.#post('edit', { id, message, text });
  }

  /**
  Open a thread on `element` with `text`, posting the element's context under an id the page makes, so sending it again opens nothing new, and with it the `aim`, when there is one: the point on the element, each side a percent of its box, or with a `width` and a `height` the box that starts there, and beside it a box's `image`, a PNG data URL, and the page's `inspect`. Resolves with the id once the server has taken it; the thread itself arrives over the socket.
  */
  public async open(element: Element, text: string, aim?: Readonly<Opening>): Promise<string> {
    const id = crypto.randomUUID();
    await this.#post('open', { ...aim, context: contextOf(element), id, text });
    return id;
  }

  /**
  Every page of the server with open threads, this one's too, counted: one `GET` of the server's URL with `?pages`, which carries no thread. Anything in the answer that is not a counted page is dropped. Rejects with no server, or with the status the server refused it with.
  */
  public async pages(): Promise<Page[]> {
    const url = this.#http('pages');
    url.search = 'pages';
    const response = await fetch(url, { signal: this.signal });
    if (!response.ok) {
      throw new Error(`hud: the server refused the pages, ${response.status}`);
    }
    const counted: unknown = await response.json();
    return Array.isArray(counted) ? counted.filter((each) => isPage(each)) : [];
  }

  /**
  Enter the picker, as `c` does: the next click on the page aims a point comment, a drag a box. Already picking, it stays; out of the document, there is none to enter.
  */
  public pick(): void {
    this.#picker?.pick();
  }

  /**
  Mark the agent's reply on the thread `id` read by the user: the server answers with the thread, whole, its reply read.
  */
  public async read(id: string): Promise<void> {
    await this.#post('read', { id });
  }

  /**
  Reopen the resolved thread `id`: the server answers with the thread, whole, open again.
  */
  public async reopen(id: string): Promise<void> {
    await this.#post('reopen', { id });
  }

  /**
  Reply on the thread `id` with `text`, under a message id the page makes, so sending it again adds nothing new. Resolves with the message's id once the server has taken it; the thread, whole, arrives over the socket.
  */
  public async reply(id: string, text: string): Promise<string> {
    const message = crypto.randomUUID();
    await this.#post('reply', { id, message, text });
    return message;
  }

  /**
  Resolve the thread `id`: the server answers with the thread, whole, resolved.
  */
  public async resolve(id: string): Promise<void> {
    await this.#post('resolve', { id });
  }

  public attributeChangedCallback(): void {
    if (!this.signal.aborted) {
      this.#open();
    }
  }

  public connectedCallback(): void {
    this.#life = new AbortController();
    if (this.hasAttribute('shell')) {
      this.#frame();
    } else {
      this.#show();
    }
    panel(this, this.#root);
    this.#open();
  }

  public disconnectedCallback(): void {
    this.#life.abort();
    this.#path = undefined;
    this.#picker = undefined;
    this.#socket.abort();
  }

  /**
  Frame the page: an iframe of the tab's own URL, first in the shadow root, each load of which shows the next page; it goes when the element leaves the document.
  */
  #frame(): void {
    const { signal } = this.#life;
    // until the frame loads, the page is the tab's own URL, and nothing is on it
    this.#load.abort();
    this.#view = ownView(this.#load.signal);
    const frame = document.createElement('iframe');
    frame.id = 'frame';
    frame.title = 'the page';
    frame.addEventListener(
      'load',
      () => {
        this.#show(frame);
      },
      { signal },
    );
    signal.addEventListener('abort', () => {
      frame.remove();
    });
    frame.src = location.href;
    this.#root.prepend(frame);
  }

  /**
  Put hud on the page just shown: framed, the tab follows it and the socket opens again for its path when that changed; then the pins and the picker, and the `view` event.
  */
  #attach(): void {
    const { frame, window: page } = this.#view;
    if (frame) {
      track(this.#view);
    }
    if (this.#path !== undefined && this.#path !== page.location.pathname) {
      this.#open();
    }
    pins(this, this.#root);
    this.#picker = picker(this, this.#root);
    this.dispatchEvent(new Event('view'));
  }

  /**
  Hold the sockets on the server at `url`, over `ws`, until they are closed: the thread socket for `page`, and with `shell`, beside it, the reload socket, the server's sibling `reload`, reloading the frame alone.
  */
  #hear(url: URL, page: string): void {
    const { signal } = this.#socket;
    if (this.hasAttribute('shell')) {
      connect(new URL('reload', url), signal, (path) => {
        reload(this.#view, path);
      });
    }
    url.searchParams.set('page', page);
    connect(url, signal, (data) => {
      this.#take(JSON.parse(data));
    });
  }

  /**
  Show the page: the element's own document, or the page the `frame` has just loaded, a new page whatever it was before. What the last page attached ends, and hud goes on this one, on a signal of its own. A frame showing another origin's page has no document to read: nothing is shown until it comes back.
  */
  #show(frame?: HTMLIFrameElement): void {
    this.#load.abort();
    this.#load = new AbortController();
    this.#picker = undefined;
    const page = frame ? frame.contentDocument?.defaultView : globalThis;
    if (!page) {
      return;
    }
    const signal = AbortSignal.any([this.#life.signal, this.#load.signal]);
    this.#view = { document: page.document, frame, signal, window: page };
    this.#attach();
  }

  /**
  Close the sockets and, with a server, open them: the page in the thread socket's URL, the page's state as its first frame, one thread per frame after, and under a shell the reload socket. A dropped socket retries with backoff until the element leaves, the server changes or the frame shows another page.
  */
  #open(): void {
    this.#socket.abort();
    this.#socket = new AbortController();
    this.#path = this.#view.window.location.pathname;
    this.#take([]);
    const url = this.server;
    if (url === undefined) {
      return;
    }
    url.protocol = url.protocol.replace('http', 'ws');
    this.#hear(url, this.#path);
  }

  /**
  The server's URL over `http`, for a request named `action`; throws with no server.
  */
  #http(action: string): URL {
    const url = this.server;
    if (url === undefined) {
      throw new Error(`hud: ${action} needs a server`);
    }
    url.protocol = url.protocol.replace('ws', 'http');
    return url;
  }

  /**
  One write: a `POST` of `action` and its fields, with the page, to the server, answered `204` once taken; its result arrives over the socket. Rejects with no server, or with the status the server refused it with.
  The JSON goes as text, a simple request: a server on another origin answers with `Access-Control-Allow-Origin` and no preflight.
  */
  async #post(action: string, fields: Readonly<Record<string, unknown>>): Promise<void> {
    const url = this.#http(action);
    const response = await fetch(url, {
      body: JSON.stringify({ action, ...fields, page: this.#view.window.location.pathname }),
      method: 'POST',
      signal: this.signal,
    });
    if (!response.ok) {
      throw new Error(`hud: the server refused the ${action}, ${response.status}`);
    }
  }

  /**
  A state frame, today a list of threads, replaces every thread; a thread frame replaces the one with its id, or adds it; any other frame is dropped.
  */
  #take(frame: unknown): void {
    if (Array.isArray(frame) && frame.every((each) => isThread(each))) {
      this.#threads = new Map(frame.map((thread) => [thread.id, thread]));
    } else if (isThread(frame)) {
      const threads = new Map(this.#threads);
      this.#threads = threads.set(frame.id, frame);
    } else {
      return;
    }
    this.dispatchEvent(new Event('threads'));
  }
}

/**
What `mount` sets on the element: `server` a hud server's URL, `false` to drop it; an option left out leaves the element's attribute as it is.
*/
type Options = { server?: string | false | undefined };

/**
Start hud: define `<hud-link>` (a page that loads hud twice keeps the first definition), then mount on the page's own element, or add one to the body when it has none. `server` sets or removes the attribute. Mounting again returns the same element.
*/
const mount = ({ server }: Options = {}): HudLink => {
  if (!customElements.get(tag)) {
    customElements.define(tag, HudLink);
  }
  const element = document.querySelector(tag) ?? document.createElement(tag);
  if (!element.isConnected) {
    document.body.append(element);
  }
  if (server === false) {
    element.removeAttribute('server');
  } else if (server !== undefined) {
    element.setAttribute('server', server);
  }
  return element;
};

/**
The `<script type="module" src>` that loaded this file, the one-line install; undefined when it was imported.
*/
const ownScript = (): HTMLScriptElement | undefined =>
  [...document.querySelectorAll<HTMLScriptElement>('script[type="module"][src]')].find(
    ({ src }) => src === import.meta.url,
  );

// loaded by its own script tag, hud mounts once, its `data-server` the server; imported, it waits for mount()
const script = ownScript();
if (script) {
  const { server } = script.dataset;
  mount({ server });
}

declare global {
  interface HTMLElementTagNameMap {
    [tag]: HudLink;
  }
}

export type { Aim, Point, Span } from './anchor.js';
export type { Context } from './context.js';
export type { Asking } from './inspect.js';
export type { Mode } from './picker.js';
export type { Look } from './pins.js';
export type { Rect, Shoot } from './shot.js';
export type { View } from './view.js';
// how the element finds a thread's element and draws its pin, for a page that draws the threads itself (docs/index.html)
export { isVisible, resolve } from './anchor.js';
export { isContext, labelOf, lookOf } from './pins.js';
export {
  HudLink,
  type Inspect,
  type Opening,
  type Options,
  type Page,
  type Thread,
  backoff,
  mount,
  tag,
};
