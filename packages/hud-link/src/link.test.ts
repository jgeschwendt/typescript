import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { afterAll, beforeEach, expect, test } from 'bun:test';
import { contextOf } from './context.js';
import type { HudLink as Link, Thread } from './link.js';

// the test server answers with Bun's own Response: happy-dom's, which replaces the global, is not one to Bun
const { Response: BUN_RESPONSE } = globalThis;
// the element's class extends HTMLElement, so the DOM exists before the module loads; a script tag is only
// looked at, never fetched
GlobalRegistrator.register({
  settings: { disableJavaScriptFileLoading: true, handleDisabledFileLoadingAsSuccess: true },
  url: 'http://localhost/',
});
const hud = await import('./link.js');
const { mount, tag } = hud;
// imported, as `import { mount }` does: nothing defined, nothing on the page until the caller mounts
const imported = [customElements.get(tag), document.body.children.length];

/**
A fresh copy of the file under `as`, as a page loading hud again runs it; `isTagged` first puts its own
`<script type="module" src>` on the page, as the one-line install does, with `server` as its `data-server`.
*/
const load = async (as: string, isTagged = false, server?: string): Promise<void> => {
  if (isTagged) {
    const script = document.createElement('script');
    const url = new URL(`link.ts?as=${as}`, import.meta.url);
    script.type = 'module';
    script.src = url.href;
    if (server !== undefined) {
      Object.assign(script.dataset, { server });
    }
    document.head.append(script);
  }
  await import(`./link.js?as=${as}`);
};

afterAll(async () => {
  // an element still on the page ends its connection while the page's globals are there to end it with
  document.body.replaceChildren();
  await GlobalRegistrator.unregister();
});
beforeEach(() => {
  document.head.replaceChildren();
  document.body.replaceChildren();
  history.replaceState(null, '', '/');
});

const host = (): Link => document.createElement(tag);

test('imported, hud waits: nothing is defined or mounted until mount()', () => {
  expect(imported).toEqual([undefined, 0]);
});

test('mount({}) defines <hud-link-next> and adds one to the body, with the defaults', () => {
  const element = mount({});
  expect(customElements.get(tag)).toBe(hud.HudLink);
  expect([...document.body.children]).toEqual([element]);
  expect([element.server, element.signal.aborted]).toEqual([undefined, false]);
});

test("mount uses the page's own element; `server` sets it, false drops it, left out it stays; again, the same element", () => {
  const own = host();
  own.setAttribute('server', 'ws://elixir.test:4000/hud');
  document.body.append(own);
  expect(mount()).toBe(own);
  expect(own.server?.href).toBe('ws://elixir.test:4000/hud');
  expect(mount({ server: false })).toBe(own);
  expect(own.server).toBeUndefined();
  expect(mount({ server: 'http://bun.test:8795/' })).toBe(own);
  expect([own.server?.href, document.querySelectorAll(tag).length]).toEqual([
    'http://bun.test:8795/',
    1,
  ]);
});

test('the one-line install: loaded by its own script tag, hud mounts itself once', async () => {
  await load('tag', true);
  const all = document.querySelectorAll(tag);
  expect(all).toHaveLength(1);
  expect(all[0]!.server).toBeUndefined();
});

test("the one-line install's `data-server` is the server; empty, the page's own host", async () => {
  await load('server', true, 'wss://elixir.test/hud');
  expect(document.querySelector(tag)!.server?.href).toBe('wss://elixir.test/hud');
  document.body.replaceChildren();
  document.head.replaceChildren();
  await load('same-host', true, '');
  expect(document.querySelector(tag)!.server?.href).toBe('http://localhost/');
});

test('a script tag for another file is not the install: hud waits', async () => {
  const other = document.createElement('script');
  other.type = 'module';
  other.src = 'http://localhost/other.js';
  document.head.append(other);
  await load('untagged');
  expect(document.querySelectorAll(tag)).toHaveLength(0);
});

test('loading hud again keeps the first definition', async () => {
  await load('again', true);
  expect(customElements.get(tag)).toBe(hud.HudLink);
});

test('an element already on the page upgrades, with an open shadow root on the host itself', () => {
  const parser = new DOMParser();
  const page = parser.parseFromString(`<${tag}></${tag}>`, 'text/html');
  document.body.replaceChildren(...page.body.childNodes);
  const element = document.querySelector(tag)!;
  expect(element).toBeInstanceOf(hud.HudLink);
  expect(element.shadowRoot!.mode).toBe('open');
});

// happy-dom does not compute the `all` shorthand: that inherited styles stop at the host is proven in a browser
// (docs page, `shadow` line); here, that every element carries the one shared reset
test("every element adopts the one shared reset, the host setting every property to its initial value, then hud's own sheet, shared too", () => {
  const [one, two] = [host(), host()];
  const [sheet, own] = one.shadowRoot!.adoptedStyleSheets;
  expect([...sheet!.cssRules].map(({ cssText }) => cssText)).toEqual([':host { all: initial; }']);
  expect(two.shadowRoot!.adoptedStyleSheets.map((each) => [sheet, own].indexOf(each))).toEqual([
    0, 1,
  ]);
});

test('`server` is the hud server URL, read live and resolved against the page; none or no URL is undefined', () => {
  const element = host();
  // mount is the one writer of the attribute in hud; here it is set by hand, as a page would
  const read = (value: string): string | undefined => {
    element.setAttribute('server', value);
    return element.server?.href;
  };
  expect(element.server).toBeUndefined();
  expect(read('wss://elixir.test/hud')).toBe('wss://elixir.test/hud');
  expect(read('/__hud')).toBe('http://localhost/__hud');
  expect(read('')).toBe('http://localhost/');
  expect(read('http://[')).toBeUndefined();
});

test('each connection has its own signal, aborted when the element leaves the document', () => {
  const element = host();
  document.body.append(element);
  const first = element.signal;
  expect(first.aborted).toBe(false);
  element.remove();
  expect(first.aborted).toBe(true);
  document.body.append(element);
  expect(element.signal).not.toBe(first);
  expect(element.signal.aborted).toBe(false);
});

test('a move within the document is a disconnect then a connect: the old signal aborts, a fresh one takes over', () => {
  const element = host();
  const box = document.createElement('div');
  document.body.append(element, box);
  const first = element.signal;
  box.append(element);
  expect(first.aborted).toBe(true);
  expect(element.signal.aborted).toBe(false);
});

/**
A first-in, first-out line: the nth `take` settles with the nth `push`, whichever comes first.
*/
const line = <T>(): { push: (item: T) => void; take: () => Promise<T> } => {
  const slots: PromiseWithResolvers<T>[] = [];
  let [pushed, taken] = [0, 0];
  const slot = (index: number): PromiseWithResolvers<T> =>
    (slots[index] ??= Promise.withResolvers<T>());
  return {
    push: (item): void => {
      slot(pushed).resolve(item);
      pushed += 1;
    },
    take: async (): Promise<T> => {
      taken += 1;
      const item = await slot(taken - 1).promise;
      return item;
    },
  };
};

type Peer = Bun.ServerWebSocket<string>;

/**
What the test server answers a `GET` of `?pages` with.
*/
const counts: { pages: unknown } = { pages: [] };

/**
A hud server reduced to the wire: each socket it accepts, its upgrade URL as data, and each it sees close.
*/
const serve = (
  port = 0,
  status = 204,
): {
  closed: ReturnType<typeof line<Peer>>;
  opened: ReturnType<typeof line<Peer>>;
  posted: ReturnType<typeof line<unknown>>;
  server: Bun.Server<string>;
} => {
  const [closed, opened, posted] = [line<Peer>(), line<Peer>(), line<unknown>()];
  const server = Bun.serve({
    fetch: async (request, bun) => {
      // happy-dom preflights even a simple request, which a browser never does
      if (request.method === 'OPTIONS') {
        return new BUN_RESPONSE(null, { headers: { 'access-control-allow-origin': '*' } });
      }
      // the other pages, counted: what the test put in `counts`
      if (request.url.endsWith('?pages')) {
        return new BUN_RESPONSE(JSON.stringify(counts.pages), {
          headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
          status: status === 204 ? 200 : status,
        });
      }
      if (request.method !== 'POST') {
        return bun.upgrade(request, { data: request.url })
          ? undefined
          : new BUN_RESPONSE(null, { status: 400 });
      }
      // an action taken comes back to every page as the thread it made
      const body = await request.text();
      posted.push(JSON.parse(body));
      if (status === 204) {
        bun.publish('page', body);
      }
      return new BUN_RESPONSE(null, { headers: { 'access-control-allow-origin': '*' }, status });
    },
    port,
    websocket: {
      close: closed.push,
      data: '',
      message: () => {
        // the socket runs server to page only: nothing the page sends on it is read
      },
      open: (peer) => {
        peer.subscribe('page');
        opened.push(peer);
      },
    },
  });
  return { closed, opened, posted, server };
};

/**
The element's threads, in order, after its next `threads` event.
*/
const changed = async (element: Link): Promise<Thread[]> => {
  await new Promise((resolve) => {
    element.addEventListener('threads', resolve, { once: true });
  });
  return element.threads.values().toArray();
};

const linked = (server: Bun.Server<string>): Link => {
  const element = host();
  element.setAttribute('server', `http://localhost:${server.port}/hud`);
  document.body.append(element);
  return element;
};

test('with no `server`, hud holds no threads', () => {
  const element = host();
  document.body.append(element);
  expect(element.threads.size).toBe(0);
});

test("the socket opens on the server's URL, `http` as `ws`, with the page's path as `page`", async () => {
  const { opened, server } = serve();
  history.pushState(null, '', '/docs/');
  linked(server);
  // the server reads the upgrade as the request it is; that the socket opens at all proves `ws`, since happy-dom,
  // like older browsers, refuses a socket URL on `http`
  const { data } = await opened.take();
  expect(data).toBe(`http://localhost:${server.port}/hud?page=%2Fdocs%2F`);
  await server.stop(true);
});

test("the first frame is the page's whole thread list; each later frame is one thread, whole, replacing its id or added", async () => {
  const { opened, server } = serve();
  const element = linked(server);
  const peer = await opened.take();
  peer.send(JSON.stringify([{ id: 'a', text: 'one' }]));
  expect(await changed(element)).toEqual([{ id: 'a', text: 'one' }]);
  peer.send(JSON.stringify({ id: 'a', text: 'two' }));
  expect(await changed(element)).toEqual([{ id: 'a', text: 'two' }]);
  peer.send(JSON.stringify({ id: 'b', text: 'three' }));
  expect(await changed(element)).toEqual([
    { id: 'a', text: 'two' },
    { id: 'b', text: 'three' },
  ]);
  await server.stop(true);
});

test('a frame that is neither a thread nor a list of threads is dropped', async () => {
  const { opened, server } = serve();
  const element = linked(server);
  const peer = await opened.take();
  for (const bad of [null, 'a', { id: 1 }, [{ id: 'a' }, {}]]) {
    peer.send(JSON.stringify(bad));
  }
  peer.send(JSON.stringify({ id: 'b' }));
  expect(await changed(element)).toEqual([{ id: 'b' }]);
  await server.stop(true);
});

test('a dropped socket retries until the server is back, and the list it sends replaces the one held', async () => {
  const first = serve();
  const element = linked(first.server);
  const gone = await first.opened.take();
  gone.send(JSON.stringify([{ id: 'gone' }]));
  await changed(element);
  const { port } = first.server;
  await first.server.stop(true);
  const again = serve(port);
  const back = await again.opened.take();
  back.send(JSON.stringify([{ id: 'kept' }]));
  expect(await changed(element)).toEqual([{ id: 'kept' }]);
  await again.server.stop(true);
});

test('retries wait from a quarter second, doubling, never over thirty seconds', () => {
  const cap = 30_000;
  expect([0, 1, 2, 7, 20].map((tries) => hud.backoff(tries))).toEqual([250, 500, 1000, cap, cap]);
});

test('leaving the document closes the socket, and nothing retries', async () => {
  const { closed, opened, server } = serve();
  const element = linked(server);
  const peer = await opened.take();
  element.remove();
  expect(await closed.take()).toBe(peer);
  // past the first retry's wait, no socket has come back
  const wait = Bun.sleep(hud.backoff(1));
  expect(await Promise.race([opened.take(), wait])).toBeUndefined();
  await server.stop(true);
});

test('a new `server` closes the old socket, drops its threads and opens one to the new URL', async () => {
  const [one, two] = [serve(), serve()];
  const element = linked(one.server);
  const peer = await one.opened.take();
  peer.send(JSON.stringify([{ id: 'a' }]));
  await changed(element);
  element.setAttribute('server', `ws://localhost:${two.server.port}/`);
  expect([await one.closed.take(), element.threads.size]).toEqual([peer, 0]);
  const { data } = await two.opened.take();
  expect(data).toBe(`http://localhost:${two.server.port}/?page=%2F`);
  await Promise.all([one.server.stop(true), two.server.stop(true)]);
});

/**
The nodes `markup` parses to, ready to place on the page.
*/
const nodes = (markup: string): Node[] => {
  const parser = new DOMParser();
  return [...parser.parseFromString(markup, 'text/html').body.childNodes];
};

/**
What `promise` rejects with, or `'resolved'`.
*/
const failure = async (promise: Promise<unknown>): Promise<unknown> => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return 'resolved';
};

test("`open` posts the element's context and the text under an id the page makes; the thread comes back over the socket", async () => {
  const { opened, posted, server } = serve();
  const element = linked(server);
  const peer = await opened.take();
  peer.send('[]');
  await changed(element);
  document.body.append(...nodes('<h2>Install</h2><pre><code>bun add hud</code></pre>'));
  const id = await element.open(document.querySelector('code')!, 'why bun?');
  const context = { heading: 'Install', label: 'bun add hud', selector: 'code', tag: 'code' };
  const sent = { action: 'open', context, id, page: '/', text: 'why bun?' };
  expect(await posted.take()).toEqual(sent);
  expect(await changed(element)).toEqual([sent]);
  await server.stop(true);
});

test("`anchor` posts the thread's id, its new element's context and the point on it, with the page", async () => {
  const { opened, posted, server } = serve();
  const element = linked(server);
  await opened.take();
  document.body.append(...nodes('<h2>Server</h2>'));
  await element.anchor('a', document.querySelector('h2')!, { left: 25, top: 75 });
  const context = { label: 'Server', selector: 'h2', tag: 'h2' };
  expect(await posted.take()).toEqual({
    action: 'anchor',
    context,
    id: 'a',
    left: 25,
    page: '/',
    top: 75,
  });
  await server.stop(true);
});

test('`edit`, `read`, `resolve`, `reopen` and `delete` post the action and the id with the page, an edit its message and text too', async () => {
  const { opened, posted, server } = serve();
  const element = linked(server);
  await opened.take();
  await element.edit('a', 'b', 'why not node?');
  expect(await posted.take()).toEqual({
    action: 'edit',
    id: 'a',
    message: 'b',
    page: '/',
    text: 'why not node?',
  });
  await element.read('a');
  expect(await posted.take()).toEqual({ action: 'read', id: 'a', page: '/' });
  await element.resolve('a');
  expect(await posted.take()).toEqual({ action: 'resolve', id: 'a', page: '/' });
  await element.reopen('a');
  expect(await posted.take()).toEqual({ action: 'reopen', id: 'a', page: '/' });
  await element.delete('a');
  expect(await posted.take()).toEqual({ action: 'delete', id: 'a', page: '/' });
  await server.stop(true);
});

test('`reply` posts the thread, the text and a message id the page made, and resolves with that id', async () => {
  const { opened, posted, server } = serve();
  const element = linked(server);
  await opened.take();
  const message = await element.reply('a', 'and on bun?');
  expect(await posted.take()).toEqual({
    action: 'reply',
    id: 'a',
    message,
    page: '/',
    text: 'and on bun?',
  });
  expect(message).toMatch(/^[\da-f-]{36}$/u);
  await server.stop(true);
});

test('a write with no `server` rejects', async () => {
  const element = host();
  expect(await failure(element.open(element, 'lost'))).toEqual(
    new Error('hud: open needs a server'),
  );
});

test('`pages` reads the other pages from one `GET` of the server with `?pages`: each its path, its open threads and those waiting on the user, anything else in the answer dropped', async () => {
  const { server } = serve();
  const element = linked(server);
  const listed = { open: 2, page: '/docs/', yours: 1 };
  counts.pages = [listed, { open: 1, page: 5, yours: 0 }, null, 'x'];
  expect(await element.pages()).toEqual([listed]);
  counts.pages = { pages: [listed] };
  expect(await element.pages()).toEqual([]);
  counts.pages = [];
  await server.stop(true);
});

test('`pages` rejects with no `server`, or with the status the server refused it with', async () => {
  const { server } = serve(0, 503);
  expect(await failure(host().pages())).toEqual(new Error('hud: pages needs a server'));
  expect(await failure(linked(server).pages())).toEqual(
    new Error('hud: the server refused the pages, 503'),
  );
  await server.stop(true);
});

test("a server's refusal rejects `open` with its status", async () => {
  const { server } = serve(0, 422);
  const element = linked(server);
  expect(await failure(element.open(element, 'refused'))).toEqual(
    new Error('hud: the server refused the open, 422'),
  );
  await server.stop(true);
});

test('a context names its element by the shortest selector unique in the page: `#id`, the tag, or `:nth-of-type` grown up the tree', () => {
  document.body.replaceChildren(
    ...nodes('<main><p>a</p><p id="lead">b</p><section><p>c</p></section></main><aside></aside>'),
  );
  const selectors = [...document.querySelectorAll('p, aside')].map(
    (element) => contextOf(element).selector,
  );
  expect(selectors).toEqual([
    'main > p:nth-of-type(1)',
    '#lead',
    'section > p:nth-of-type(1)',
    'aside',
  ]);
  for (const selector of selectors) {
    expect(document.querySelectorAll(selector)).toHaveLength(1);
  }
  // out of the page, nothing is unique: the selector is the element's own step, matching nothing
  expect(contextOf(document.createElement('p')).selector).toBe('p:nth-of-type(1)');
});

test("a context's label is the alt, else the aria-label, else the opening text, cut to 120 characters; before any heading, it has none", () => {
  const long = 'word '.repeat(40);
  document.body.replaceChildren(
    ...nodes(`<img alt="a chart"><button aria-label="close">×</button><p>  ${long}</p>`),
  );
  const [image, button, text] = [...document.body.children].map((element) => contextOf(element));
  expect([image!.label, button!.label, text!.label]).toEqual([
    'a chart',
    'close',
    long.trim().slice(0, 120),
  ]);
  expect(Object.hasOwn(image!, 'heading')).toBe(false);
});

test('two elements on one page live apart', () => {
  const [one, two] = [host(), host()];
  document.body.append(one, two);
  one.remove();
  expect([one.signal.aborted, two.signal.aborted]).toEqual([true, false]);
  expect(one.shadowRoot).not.toBe(two.shadowRoot);
});
