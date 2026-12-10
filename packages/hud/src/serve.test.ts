import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { afterAll, expect, spyOn, test } from 'bun:test';
import type { Thread } from './index.js';

// a thread as the old wire carries it, and as the store and the new wire hold it
type Wired = Thread & { context?: string };
type Kept = Pick<Thread, 'height' | 'id' | 'inspect' | 'page' | 'status' | 'width'> & {
  context: { heading?: string; label: string; selector: string; tag: string };
  left?: number;
  messages: (Thread['messages'][number] & { id: string })[];
  read: boolean;
  top?: number;
  turn: string;
};

const { chmodSync, mkdtempSync, statSync } = process.getBuiltinModule('node:fs');
const { tmpdir } = process.getBuiltinModule('node:os');

const bunResponse = Response;
// Bun's own socket, which takes headers: the DOM a later test registers swaps the global for one that does not
const bunSocket = WebSocket;
const get = fetch;
const directory = mkdtempSync(`${tmpdir()}/hud-`);
const pages = `${directory}/docs`;
const parse: (text: string) => Wired[] = JSON.parse;
const parseKept: (text: string) => Kept[] = JSON.parse;
// the fields the old wire derives, which the store and the new wire never hold
const wireOnly = new Set(['selector', 'state', 'x', 'y']);
const backlog: string[] = [];
await Bun.write(
  `${pages}/index.html`,
  `<html><body><p id="intro">Before any heading</p><h1>Docs</h1><h2>Data
  root</h2><img alt="Five stations" src="a.png"><button aria-label="Zoom">+</button></body></html>`,
);
await Bun.write(`${pages}/page.css`, 'p {}');
await Bun.write(
  `${pages}/owned.html`,
  '<body><hud-link-old id="h"></hud-link-old><script type="module" src="build/hud.js" data-hud></script></body>',
);
Bun.env['XDG_STATE_HOME'] = `${directory}/state`;
// the state dir is watched too: the store written inside a watched dir must stay silent
Bun.argv.splice(
  2,
  Infinity,
  pages,
  '--layer',
  'old',
  '--port',
  '0',
  '--watch',
  `${directory}/state`,
  '--inspect-timeout',
  '150',
  '--origin',
  'http://allowed.example/any/page',
  '--origin',
  'https://other.example',
);
const log = spyOn(console, 'log').mockReturnValue();
const { server } = await import('./serve.js');
const base = server.url.href;
const store = Bun.file(`${directory}/state/hud/${pages.slice(1).replaceAll('/', '-')}.json`);

const until = async (check: () => boolean): Promise<void> => {
  if (check()) {
    return;
  }
  await Bun.sleep(5);
  await until(check);
};
// a watched write's event can land after its test, so reload frames are kept only where a test asks for them
const listen = async (
  path: string,
  isReloading = false,
): Promise<{ frames: string[]; socket: WebSocket }> => {
  const frames: string[] = [];
  const socket = new WebSocket(`${base.replace('http', 'ws')}__hud/${path}`);
  socket.addEventListener('message', ({ data }) => {
    const frame = String(data);
    if (isReloading || !frame.startsWith('{"reload":')) {
      frames.push(frame);
    }
  });
  await until(() => socket.readyState === WebSocket.OPEN);
  await Bun.sleep(20);
  return { frames, socket };
};
/**
Send an `open` frame on the old socket and return the thread it made, from the first frame that holds a thread the latest frame before the send lacked: a broadcast of an earlier move still in flight is never taken for it.
*/
const opening = async (
  { frames, socket }: { frames: string[]; socket: WebSocket },
  detail: object,
): Promise<Wired> => {
  const listed = (): Wired[] => (frames.length === 0 ? [] : parse(frames.at(-1)!));
  const known = new Set(listed().map(({ id }) => id));
  socket.send(JSON.stringify({ ...detail, name: 'open' }));
  await until(() => listed().some(({ id }) => !known.has(id)));
  return listed().find(({ id }) => !known.has(id))!;
};
const watch = async (): Promise<string[]> => {
  const { frames, socket } = await listen('watch');
  socket.close();
  return frames;
};
const text = async (path: string): Promise<string> => {
  const response = await get(`${base}${path}`);
  return response.text();
};
// an agent's move, carrying the watch's token when it is `sent` one
const post = async (path: string, body: unknown, sent?: string): Promise<[number, unknown]> => {
  const response = await get(`${base}__hud/${path}`, {
    body: JSON.stringify(body),
    headers: sent === undefined ? {} : { 'x-hud-token': sent },
    method: 'POST',
  });
  return [response.status, await response.json()];
};
const saved = async (): Promise<Kept[]> => parseKept(await store.text());
const ids = async (): Promise<string[]> => {
  const threads = await saved();
  return threads.map(({ id }) => id);
};

afterAll(async () => {
  await server.stop(true);
  await GlobalRegistrator.unregister();
});

test('serves the dir with the layer injected, nothing cached', async () => {
  const responses = await Promise.all(
    ['', 'page.css', 'nope', '__hud/client.js'].map(async (path) => get(`${base}${path}`)),
  );
  const [page, css, , client] = await Promise.all(
    responses.map(async (response) => response.text()),
  );
  expect(log).toHaveBeenCalledWith(`${base} · watch ws://127.0.0.1:${server.port}/__hud/watch`);
  expect(page).toEndWith(
    '<hud-link-old server></hud-link-old><script type="module" src="/__hud/client.js"></script></body></html>',
  );
  // a page that mounts hud itself keeps its place for <hud-link-old>, the server's build replacing its script
  const owned = await get(`${base}owned.html`);
  expect(await owned.text()).toBe(
    '<body><hud-link-old server id="h"></hud-link-old><script type="module" src="/__hud/client.js"></script></body>',
  );
  expect([css, client?.includes('/__hud/ws')]).toEqual(['p {}', true]);
  expect(responses.map(({ headers, status }) => [status, headers.get('cache-control')])).toEqual([
    [200, 'no-store'],
    [200, 'no-store'],
    [404, 'no-store'],
    [200, 'no-store'],
  ]);
});

/**
`path` as a browser asks for it: `dest` is its `Sec-Fetch-Dest`, `document` for the tab's own navigation, `iframe` for a frame's.
*/
const loaded = async (path: string, destination: string, method = 'GET'): Promise<string> => {
  const response = await get(`${base}${path}`, {
    headers: { 'sec-fetch-dest': destination },
    method,
  });
  return `${response.headers.get('cache-control')} ${await response.text()}`;
};

test('a tab’s navigation gets the shell whatever the path holds, and the frame under it the page with its <hud-link-old> alone', async () => {
  const shell = await loaded('', 'document');
  expect(shell).toStartWith('no-store <!doctype html>');
  expect(shell).toEndWith(
    '<body><hud-link-old server shell></hud-link-old><script type="module" src="/__hud/client.js"></script></body></html>',
  );
  // the same shell for a page that is not there or is no page: the frame shows what the path holds
  expect([await loaded('nope', 'document'), await loaded('page.css', 'document')]).toEqual([
    shell,
    shell,
  ]);
  expect(await loaded('', 'iframe')).toEndWith(
    '+</button><hud-link-old server></hud-link-old></body></html>',
  );
  expect(await loaded('owned.html', 'iframe')).toBe(
    'no-store <body><hud-link-old server id="h"></hud-link-old></body>',
  );
  // hud's own routes are never framed, and a form posted from the tab gets the page, the layer in it
  expect(await loaded('__hud/threads', 'document')).toBe('no-store []');
  expect(await loaded('', 'document', 'POST')).toEndWith(
    '<hud-link-old server></hud-link-old><script type="module" src="/__hud/client.js"></script></body></html>',
  );
});

const foreign = 'http://evil.example';
const own = base.slice(0, -1);
// Bun's WebSocket takes headers; lib DOM types its constructor without them
const construct: (target: typeof WebSocket, rest: [string, Bun.WebSocketOptions]) => WebSocket =
  Reflect.construct;
const opens = async (path: string, origin: string): Promise<boolean> => {
  const socket = construct(bunSocket, [
    `${base.replace('http', 'ws')}${path}`,
    { headers: { origin } },
  ]);
  const { promise, resolve } = Promise.withResolvers<boolean>();
  socket.addEventListener('open', () => {
    resolve(true);
  });
  socket.addEventListener('close', () => {
    resolve(false);
  });
  const isOpen = await promise;
  socket.close();
  return isOpen;
};
const statusOf = async (path: string, init: RequestInit): Promise<number> => {
  const response = await get(`${base}${path}`, init);
  return response.status;
};

test('a foreign Host or Origin is refused 403 on a route and on each channel; its own passes', async () => {
  const reply = { body: '{"id":"nope","text":"x"}', method: 'POST' };
  expect(
    await Promise.all([
      statusOf('__hud/threads', { headers: { host: 'evil.example' } }),
      statusOf('__hud/threads', { headers: { host: `evil.example:${server.port}` } }),
      statusOf('__hud/threads', { headers: { origin: foreign } }),
      statusOf('__hud/threads', { headers: { origin: 'null' } }),
      statusOf('__hud/reply', { ...reply, headers: { origin: foreign } }),
      statusOf('', { headers: { origin: foreign } }),
      statusOf('__hud/ws', { headers: { origin: foreign, upgrade: 'websocket' } }),
      statusOf('__hud/watch', { headers: { origin: foreign, upgrade: 'websocket' } }),
      statusOf('__hud/reload', { headers: { origin: foreign, upgrade: 'websocket' } }),
    ]),
  ).toEqual([403, 403, 403, 403, 403, 403, 403, 403, 403]);
  expect(
    await Promise.all([
      statusOf('__hud/threads', {}),
      statusOf('__hud/threads', { headers: { origin: own } }),
      statusOf('__hud/threads', {
        headers: { host: `LOCALHOST:${server.port}`, origin: `http://localhost:${server.port}` },
      }),
      statusOf('__hud/reply', { ...reply, headers: { origin: own } }),
    ]),
  ).toEqual([200, 200, 200, 404]);
  expect(
    await Promise.all([
      opens('__hud/ws', foreign),
      opens('__hud/watch', foreign),
      opens('__hud/reload', foreign),
      opens('__hud/ws', own),
      opens('__hud/watch', own),
      opens('__hud/reload', own),
    ]),
  ).toEqual([false, false, false, true, true, true]);
  // the new element's way in, its POST and its socket, is behind the same gate
  const read = { body: '{"action":"read","id":"nope","page":"/"}', method: 'POST' };
  expect([
    await statusOf('__hud/link', { ...read, headers: { origin: foreign } }),
    await statusOf('__hud/link', { ...read, headers: { origin: own } }),
    await opens('__hud/link?page=/', foreign),
    await opens('__hud/link?page=/', own),
  ]).toEqual([403, 404, false, true]);
  await Bun.sleep(30);
});

const request = async (query: string): Promise<[number, unknown]> => {
  const response = await get(`${base}__hud/inspect?${query}`);
  return [response.status, await response.json()];
};
type Asked = { request: string; selector: string; x?: number; y?: number };
const parseAsked: (text: string) => { inspect: Asked } = JSON.parse;

test('/__hud/inspect asks one tab over the socket: the newest, or the one on `page`; 503, 404 and 504 say why', async () => {
  expect(await request('selector=h1')).toEqual([503, { error: 'no tab' }]);
  const old = await listen('ws');
  const fresh = await listen('ws');
  old.socket.send('{"name":"hello","page":"/a"}');
  fresh.socket.send('{"name":"hello","page":"/b"}');
  await Bun.sleep(20);
  expect(await request('selector=h1&page=/c')).toEqual([503, { error: 'no tab' }]);
  // the tab reads the request frame and answers with the JSON text `state`
  const asked = async (
    query: string,
    tab: { frames: string[]; socket: WebSocket },
    state?: string,
  ): Promise<[number, unknown, unknown]> => {
    const count = tab.frames.length;
    const pending = request(query);
    await until(() => tab.frames.length > count);
    const { inspect } = parseAsked(tab.frames.at(-1)!);
    if (state !== undefined) {
      tab.socket.send(`{"name":"inspect","request":"${inspect.request}","state":${state}}`);
    }
    const [status, body] = await pending;
    return [status, body, { ...inspect, request: typeof inspect.request }];
  };
  expect(await asked('selector=h1&x=10&y=20', fresh, '{"camera":1}')).toEqual([
    200,
    { state: { camera: 1 } },
    { request: 'string', selector: 'h1', x: 10, y: 20 },
  ]);
  expect(await asked('selector=h1&page=/a', old, '{}')).toEqual([
    200,
    { state: {} },
    { request: 'string', selector: 'h1' },
  ]);
  const [lost, silent] = [
    await asked('selector=nope', fresh, 'null'),
    await asked('selector=h1', fresh),
  ];
  expect([lost.slice(0, 2), silent.slice(0, 2)]).toEqual([
    [404, { error: 'no such element' }],
    [504, { error: 'no reply' }],
  ]);
  // an answer to nothing is ignored
  fresh.socket.send('{"name":"inspect","request":"stale","state":{}}');
  fresh.socket.close();
  await Bun.sleep(30);
  expect(await request('selector=h1&page=/b')).toEqual([503, { error: 'no tab' }]);
  old.socket.close();
  await Bun.sleep(30);
});

test('the store starts empty under XDG_STATE_HOME; a watch is sent one line per open thread waiting on the agent’s read, the line that left it unread', async () => {
  const { frames, socket } = await listen('ws');
  const emit = (name: string, detail: object): void => {
    socket.send(JSON.stringify({ ...detail, name }));
  };
  for (const comment of ['asked', 'first\nline', 'closed']) {
    emit('open', { context: 'img "a"', page: '/', selector: 'img', text: comment, x: 1, y: 2 });
  }
  await until(() => frames.length === 4);
  const [answered, waiting, closed] = await ids();
  await post('read', { id: answered });
  await post('reply', { id: answered, text: 'answered' });
  emit('reply', { id: waiting, text: 'again' });
  emit('resolve', { id: closed });
  await until(() => frames.length === 8);
  socket.close();
  // the line that left it unread, as stored: a later word on a thread still unread leaves it standing
  backlog.push(`comment ${waiting!.slice(0, 8)} / img "a" | first line`);
  expect([frames[0], await watch()]).toEqual(['[]', backlog]);
  // a line sent to a watch reads nothing: the thread waits on the agent's own read
  expect(parse(await text('__hud/threads')).map(({ state }) => state)).toEqual([
    'open.yours.unread',
    'open.waiting.queued',
    'resolved',
  ]);
});

test('browser events persist, broadcast and stream; agent replies land live', async () => {
  const { frames, socket: watcher } = await listen('watch');
  const html = await text('');
  GlobalRegistrator.register({
    settings: { handleDisabledFileLoadingAsSuccess: true },
    url: base,
  });
  const sockets: WebSocket[] = [];
  class Recorded extends WebSocket {
    public constructor(...rest: ConstructorParameters<typeof WebSocket>) {
      super(...rest);
      sockets.push(this);
    }
  }
  // the server under test answers with Bun's Response; the client's sockets are recorded
  Object.assign(globalThis, { Response: bunResponse, WebSocket: Recorded });
  const parser = new DOMParser();
  const parsed = parser.parseFromString(html.replace(/<script.+script>/u, ''), 'text/html');
  document.body.replaceChildren(...parsed.body.childNodes);
  await import('./client.js');
  const shadow = document.querySelector('hud-link-old> div')!.shadowRoot!;
  const pins = (): number => shadow.querySelectorAll('button[data-status]').length;
  // the resolved backlog thread is hidden by default
  await until(() => pins() === 2);
  const host = document.querySelector('hud-link-old')!;
  const send = async (name: string, detail: object, count = frames.length + 1): Promise<void> => {
    host.dispatchEvent(new CustomEvent(`hud:${name}`, { detail }));
    await until(() => frames.length === count);
  };
  const open = async (selector: string): Promise<void> =>
    send('open', { selector, text: `on\n${selector}`, x: 5, y: 6 });
  await open('img');
  await open('button');
  await open('#intro');
  const opened = await ids();
  const [img, button, intro] = opened.slice(3);
  const [image, zoom, lead] = [img!.slice(0, 8), button!.slice(0, 8), intro!.slice(0, 8)];
  // a word on a thread still waiting on the agent's read, a resolve, a re-pin and a delete say nothing to the watch
  await send('reply', { id: img, text: 'more' }, frames.length);
  await send('resolve', { id: img }, frames.length);
  await send('reopen', { id: img });
  await send('anchor', { id: button, selector: 'h1', x: 7, y: 8 }, frames.length);
  await send('delete', { id: intro }, frames.length);
  await send('delete', { id: 'gone' }, frames.length);
  await until(() => pins() === 4);
  expect(frames).toEqual([
    ...backlog,
    `comment ${image} / img "Five stations" · under "Data root" | on img`,
    `comment ${zoom} / button "Zoom" · under "Data root" | on button`,
    `comment ${lead} / p "Before any heading" | on #intro`,
    `status ${image} open`,
  ]);
  // the store holds the new element's shape, the old frame's context string read back into it; the old wire derives
  // its own again
  const threads = await saved();
  expect(threads.find(({ id }) => id === button)).toMatchObject({
    context: { label: 'Docs', selector: 'h1', tag: 'h1' },
    left: 7,
    top: 8,
  });
  expect(threads.find(({ id }) => id === img)?.context).toEqual({
    heading: 'Data root',
    label: 'Five stations',
    selector: 'img',
    tag: 'img',
  });
  expect(parse(await text('__hud/threads')).find(({ id }) => id === button)).toMatchObject({
    context: 'h1 "Docs"',
    selector: 'h1',
    x: 7,
    y: 8,
  });
  await post('read', { id: image });
  expect([
    await post('reply', { id: 'nope', text: 'x' }),
    await post('reply', { id: '', text: 'x' }),
    await post('reply', { id: image, text: 'agent says' }),
  ]).toMatchObject([
    [404, { error: '0 threads match' }],
    [409, { error: '5 threads match' }],
    [200, { messages: [{}, { author: 'user' }, { author: 'agent', text: 'agent says' }] }],
  ]);
  await until(() => shadow.textContent.includes('agent says'));
  // the stored line is the one sent, as it was sent: before the re-pin
  expect(await watch()).toEqual([
    ...backlog,
    `comment ${zoom} / button "Zoom" · under "Data root" | on button`,
  ]);
  await send('reply', { id: img, text: 'after' });
  expect(await watch()).toContain(`reply ${image} / | after`);
  const [, waited] = backlog[0]!.split(' ', 2);
  await post('read', { id: waited });
  expect(await post('resolve', { id: waited })).toMatchObject([200, { status: 'resolved' }]);
  // the agent's own moves say nothing to the watch
  expect(frames.at(-1)).toBe(`reply ${image} / | after`);
  // the old wire is the store in that wire's shape: derived from it, each thread's `state`, `selector`, `x`, `y`
  // and context string, none of which the store holds; the rest, each message's id included, as stored
  const served = parse(await text('__hud/threads'));
  const stored = await saved();
  const derived: unknown = served.map(({ context, selector, state, x, y, ...thread }) => ({
    ...thread,
    selector: [selector, typeof context, typeof state],
    x: [x, y],
  }));
  const held: unknown = stored.map(({ context, left, top, ...thread }) => ({
    ...thread,
    selector: [context.selector, 'string', 'string'],
    x: [left, top],
  }));
  expect(derived).toEqual(held);
  expect(
    stored.flatMap((thread) => Object.keys(thread)).filter((key) => wireOnly.has(key)),
  ).toEqual([]);
  // the opening message has its thread's id, and no two messages share one
  const made = stored.flatMap(({ messages }) => messages.map((message) => message.id));
  expect(stored.every(({ id, messages }) => messages[0]?.id === id)).toBe(true);
  expect(made.filter((id, index) => made.indexOf(id) !== index)).toEqual([]);
  expect(served.map(({ state }) => state)).toEqual([
    'open.yours.unread',
    'resolved',
    'resolved',
    'open.waiting.queued',
    'open.waiting.queued',
  ]);
  // the client's socket, then two watches: the dropped client reconnects as the fourth
  sockets[0]!.close();
  await until(() => sockets[3]?.readyState === WebSocket.OPEN);
  await send('resolve', { id: img }, frames.length);
  // resolved threads leave the page: the first comment and the button's remain
  await until(() => pins() === 2);
  // the next tests need nobody watching
  watcher.close();
  await Bun.sleep(50);
});

test('the client answers an inspect request with what hud:context attaches, {} for none, 404 for no element', async () => {
  const asked: unknown[] = [];
  document.querySelector('h1')!.addEventListener('hud:context', ({ detail }) => {
    asked.push(detail.point);
    detail.attach({ probe: 1 });
  });
  // the client says its page on connect: the raw sockets of earlier tests say none
  await Bun.sleep(50);
  expect([
    await request('selector=h1&page=/'),
    await request('selector=img&x=10&y=20&page=/'),
    await request('selector=nope&page=/'),
  ]).toEqual([
    [200, { state: { probe: 1 } }],
    [200, { state: {} }],
    [404, { error: 'no such element' }],
  ]);
  expect(asked).toEqual([{ x: 0, y: 0 }]);
});

test('a changed file reaches the browser as a reload frame; the client swaps css or reloads', async () => {
  // a new directory is itself a change: settle it before the frames under test
  await Bun.write(`${pages}/sub/page.css`, 'p {}');
  await Bun.sleep(100);
  const { frames } = await listen('ws', true);
  // the reload socket carries the same changes and nothing else: each path as plain text, and no frame on its join
  const plain = await listen('reload', true);
  frames.length = 0;
  await Bun.write(`${pages}/.hidden.css`, 'x');
  await Bun.write(`${pages}/node_modules/x.js`, 'x');
  await Bun.write(`${pages}/sub/page.css`, 'p {}');
  await Bun.write(`${pages}/new.html`, '<p></p>');
  await until(() => frames.length === 2);
  await Bun.sleep(100);
  expect(frames).toEqual(['{"reload":"sub/page.css"}', '{"reload":"new.html"}']);
  expect(plain.frames).toEqual(['sub/page.css', 'new.html']);
  // a frame sent on it is not a move
  plain.socket.send('{"name":"open","page":"/","selector":"h1","text":"x","x":1,"y":2}');
  plain.socket.close();
  // an event that leaves a file as its last frame found it (a write's late echo, a chmod) sends none
  chmodSync(`${pages}/new.html`, statSync(`${pages}/new.html`).mode);
  await Bun.write(`${pages}/mark.css`, 'p {}');
  await until(() => frames.includes('{"reload":"mark.css"}'));
  expect(frames.slice(2)).toEqual(['{"reload":"mark.css"}']);
  // a delete sends one frame, an event that finds the file still gone none, its return one
  const gone = `${pages}/gone.css`;
  await Bun.write(gone, 'p {}');
  await until(() => frames.length === 4);
  await Bun.file(gone).delete();
  await until(() => frames.length === 5);
  await Bun.write(gone, 'p {}');
  await Bun.file(gone).delete();
  await Bun.write(`${pages}/mark.css`, 'p { }');
  await until(() => frames.length === 6);
  await Bun.write(gone, 'p {}');
  await until(() => frames.length === 7);
  expect(frames.slice(3)).toEqual([
    '{"reload":"gone.css"}',
    '{"reload":"gone.css"}',
    '{"reload":"mark.css"}',
    '{"reload":"gone.css"}',
  ]);

  const [first, second, icon] = [
    ['stylesheet', '/page.css'],
    ['stylesheet', '/sub/page.css'],
    ['icon', '/i.png'],
  ].map(([relation, href]) =>
    Object.assign(document.createElement('link'), { href, rel: relation }),
  );
  document.head.replaceChildren(first!, second!, icon!);
  const reload = spyOn(location, 'reload').mockReturnValue();
  scrollTo(0, 42);
  await Bun.write(`${pages}/sub/page.css`, 'p { color: red }');
  await until(() => second!.href.includes('hud='));
  expect([first!.href, reload.mock.calls.length]).toEqual([`${base}page.css`, 0]);
  await Bun.write(`${pages}/other.css`, 'p {}');
  await until(() => first!.href.includes('hud='));
  expect(reload.mock.calls.length).toBe(0);
  await Bun.write(`${pages}/new.html`, '<p>2</p>');
  await until(() => reload.mock.calls.length === 1);
  expect(sessionStorage.getItem('hud:scroll')).toBe('42');
  scrollTo(0, 0);
  dispatchEvent(new Event('load'));
  expect(sessionStorage.getItem('hud:scroll')).toBeNull();
  expect(scrollY).toBe(42);
});

test('threads move by the thread machine: receipts, refusals, edits, boxes and deletes', async () => {
  const tab = await listen('ws');
  const { frames, socket } = tab;
  const latest = (id: string): Wired => parse(frames.at(-1)!).find((found) => found.id === id)!;
  const move = async (name: string, detail: object): Promise<void> => {
    const count = frames.length;
    socket.send(JSON.stringify({ ...detail, name }));
    await until(() => frames.length > count);
  };
  const agent = async (path: string, id: string, said = 'agent'): Promise<[number, unknown]> => {
    const count = frames.length;
    const result = await post(path, { id, text: said });
    await until(() => result[0] !== 200 || frames.length > count);
    return result;
  };
  const open = async (): Promise<string> => {
    const { id } = await opening(tab, {
      context: 'h1',
      page: '/m',
      selector: 'h1',
      text: 'hi',
      x: 1,
      y: 2,
    });
    return id;
  };
  const states = (id: string): string[] => [latest(id).state, latest(id).status];

  const id = await open();
  expect(states(id)).toEqual(['open.waiting.queued', 'open']);
  expect(latest(id)).toMatchObject({ read: false, turn: 'agent' });
  // the agent's first move on an unread thread is its read: a reply does not read for it
  expect(await agent('reply', id)).toEqual([
    409,
    { error: 'agent.reply not taken in open.waiting.queued' },
  ]);
  await agent('read', id);
  expect(states(id)[0]).toBe('open.waiting.read');
  await agent('reply', id);
  expect(states(id)).toEqual(['open.yours.unread', 'open']);
  expect(latest(id)).toMatchObject({ read: false, turn: 'user' });
  expect(latest(id)).not.toHaveProperty('seen');
  // a status is work beside the turn: on the user's turn it moves no receipt, which shows through until read
  await agent('status', id, 'one more thing');
  expect([states(id)[0], latest(id).activity]).toEqual(['open.yours.unread', 'one more thing']);
  await move('read', { id });
  expect([states(id)[0], latest(id).turn]).toEqual(['open.status', 'user']);
  await agent('reply', id, 'and this');
  expect([states(id)[0], latest(id).activity]).toEqual(['open.yours.unread', undefined]);
  await move('read', { id });
  expect(states(id)[0]).toBe('open.yours.read');
  await move('reply', { id, text: 'more' });
  expect(states(id)[0]).toBe('open.waiting.queued');
  await agent('read', id);
  await agent('status', id);
  expect(states(id)[0]).toBe('open.status');
  // the status is stored on the thread, blank falling back to "on it"
  expect(latest(id).activity).toBe('agent');
  await agent('status', id, 'planning');
  expect(latest(id).activity).toBe('planning');
  await agent('status', id, '');
  expect(latest(id).activity).toBe('on it');
  expect(await agent('read', id)).toEqual([409, { error: 'agent.read not taken in open.status' }]);
  // a move the machine does not take changes nothing and answers the sender the threads as they were
  await move('read', { id });
  expect(frames.at(-1)).toBe(frames.at(-2));
  await move('read', { id: 'nope' });
  expect(frames.at(-1)).toBe(frames.at(-2));
  // and so does a malformed frame: not JSON, not an object, a name the wire does not have, or a field of the move
  // missing or of another type
  const held = frames.at(-1);
  const count = frames.length;
  const pin = { page: '/m', selector: 'h1', text: 'x', x: 1, y: 2 };
  const malformed = [
    'not json',
    'null',
    '[]',
    '{"name":"open","page":"/m","selector":"h1","text":"x","x":1e999,"y":2}',
    ...[
      { id },
      { id, name: 'unheard of' },
      { id, name: ['read'] },
      { id: [id], name: 'read' },
      { id, name: 'reply', text: 5 },
      { id, name: 'reply' },
      { id, index: '0', name: 'edit', text: 'x' },
      { id, name: 'anchor', selector: 'h1', x: 1 },
      { context: {}, id, name: 'anchor', selector: 'h1', x: 1, y: 2 },
      { id, inspect: 'camera', name: 'anchor', selector: 'h1', x: 1, y: 2 },
      { ...pin, name: 'open', selector: undefined },
      { ...pin, name: 'open', page: undefined },
      { ...pin, name: 'open', text: undefined },
      { ...pin, height: '3', name: 'open' },
      { ...pin, name: 'open', shot: 5 },
      { name: 'hello' },
      { name: 'inspect', state: {} },
    ].map((frame) => JSON.stringify(frame)),
  ];
  for (const frame of malformed) {
    socket.send(frame);
  }
  await until(() => frames.length === count + malformed.length);
  expect(frames.slice(count)).toEqual(malformed.map(() => held!));

  // the owner editing mid-status leaves the agent's status standing and hands the agent the turn, unread
  await move('edit', { id, index: 0, text: 'hello' });
  expect(states(id)[0]).toBe('open.waiting.queued');
  expect(latest(id).activity).toBe('on it');
  await agent('read', id);
  expect(states(id)[0]).toBe('open.status');
  expect(latest(id).messages[0]).toMatchObject({ text: 'hello' });
  expect(latest(id).messages[0]?.edited).toBeDefined();
  await move('edit', { id, index: 1, text: 'no' });
  await move('edit', { id, index: 9, text: 'no' });
  expect(latest(id).messages.map((message) => message.text)).toEqual([
    'hello',
    'agent',
    'and this',
    'more',
  ]);

  await move('anchor', { context: 'p "a"', height: 30, id, selector: 'p', width: 20, x: 5, y: 6 });
  expect(latest(id)).toMatchObject({ context: 'p "a"', height: 30, selector: 'p', width: 20 });
  await move('anchor', { context: 'h1', id, selector: 'h1', x: 7, y: 8 });
  expect(latest(id)).toMatchObject({ selector: 'h1', x: 7, y: 8 });
  expect(latest(id)).not.toHaveProperty('height');

  // leaving open ends the status with the work it marked
  await move('resolve', { id });
  expect(states(id)).toEqual(['resolved', 'resolved']);
  expect(latest(id).activity).toBeUndefined();
  expect(await agent('reply', id)).toEqual([409, { error: 'agent.reply not taken in resolved' }]);
  await move('reply', { id, text: 'again' });
  expect(states(id)).toEqual(['open.waiting.queued', 'open']);
  // opening a resolved thread hands it to the agent, unread, whoever spoke last
  await agent('read', id);
  await agent('reply', id);
  await move('resolve', { id });
  await move('reopen', { id });
  expect(states(id)).toEqual(['open.waiting.queued', 'open']);
  await move('delete', { id });
  expect(parse(frames.at(-1)!).some((found) => found.id === id)).toBe(false);

  // on an unread thread the agent's status and resolve wait for its read
  const asked = await open();
  expect([await agent('status', asked), await agent('resolve', asked)]).toEqual([
    [409, { error: 'agent.status not taken in open.waiting.queued' }],
    [409, { error: 'agent.resolve not taken in open.waiting.queued' }],
  ]);
  await agent('read', asked);
  await agent('resolve', asked);
  expect(states(asked)).toEqual(['resolved', 'resolved']);
  // the agent may delete too, answered with the thread it deleted
  expect(await agent('delete', asked)).toMatchObject([200, { id: asked, state: 'deleted' }]);
  expect(parse(frames.at(-1)!).some((found) => found.id === asked)).toBe(false);
  socket.close();
});

// the watch line of a thread opened on `/w`, pinned to an element the frame says nothing of
const line = (id: string, words: string): string => `comment ${id.slice(0, 8)} /w  | ${words}`;

test('the first watch with a token is the actor and holds the lock until it drops: another actor is refused 409 and so is an agent’s move without the holder’s token, observers hear the same lines, and with no actor a move is taken', async () => {
  const tab = await listen('ws');
  const { frames, socket } = tab;
  const open = async (words: string): Promise<string> => {
    const { id } = await opening(tab, { page: '/w', selector: 'h1', text: words, x: 1, y: 2 });
    return id;
  };
  const held = [409, { error: 'the lock is held' }];
  // nobody watches: an agent's move is taken, with a token or none
  const alone = await open('nobody watches');
  expect([
    await post('read', { id: alone }, 'anyone'),
    await post('status', { id: alone, text: 'looking' }),
  ]).toMatchObject([
    [200, { state: 'open.waiting.read' }],
    [200, { state: 'open.status' }],
  ]);
  const first = await open('before the actor');
  const actor = await listen('watch?token=one');
  const observer = await listen('watch');
  // each is sent the backlog; neither's line reads the thread
  expect(actor.frames.at(-1)).toBe(line(first, 'before the actor'));
  expect(observer.frames).toEqual(actor.frames);
  expect(parse(frames.at(-1)!).find(({ id }) => id === first)).toMatchObject({ read: false });
  // a second actor is refused while the lock is held; the holder's own token, or none (empty is none), connects
  expect([
    await statusOf('__hud/watch?token=two', { headers: { upgrade: 'websocket' } }),
    await opens('__hud/watch?token=two', own),
    await opens('__hud/watch?token=one', own),
    await opens('__hud/watch?token=', own),
  ]).toEqual([409, false, true, true]);
  await Bun.sleep(30);
  // the holder's second socket dropped, the lock still held: only the holder's token moves a thread as the agent
  expect([
    await post('read', { id: first }),
    await post('read', { id: first }, 'two'),
    await post('delete', { id: alone }, ''),
    await post('read', { id: first }, 'one'),
  ]).toMatchObject([held, held, held, [200, { read: true }]]);
  const second = await open('while watched');
  await until(() => actor.frames.at(-1) === line(second, 'while watched'));
  await until(() => observer.frames.length === actor.frames.length);
  expect(observer.frames).toEqual(actor.frames);
  // a frame sent on a watch is not a move
  const before = await ids();
  observer.socket.send('{"name":"open","page":"/w","selector":"h1","text":"x","x":1,"y":2}');
  await Bun.sleep(30);
  expect(await ids()).toEqual(before);
  // the actor's drop frees the lock: a move is taken again, and the next actor to connect takes it, with the backlog
  actor.socket.close();
  await Bun.sleep(30);
  expect(await post('reply', { id: first, text: 'done' })).toMatchObject([200, { turn: 'user' }]);
  const next = await listen('watch?token=two');
  expect(next.frames.at(-1)).toBe(line(second, 'while watched'));
  expect(next.frames).not.toContain(line(first, 'before the actor'));
  expect([
    await post('read', { id: second }, 'one'),
    await post('read', { id: second }, 'two'),
  ]).toMatchObject([held, [200, { read: true }]]);
  expect(
    await Promise.all([alone, first, second].map(async (id) => post('delete', { id }, 'two'))),
  ).toMatchObject([
    [200, { state: 'deleted' }],
    [200, { state: 'deleted' }],
    [200, { state: 'deleted' }],
  ]);
  for (const each of [next.socket, observer.socket, socket]) {
    each.close();
  }
  await Bun.sleep(50);
  expect(await post('read', { id: 'nope' })).toEqual([404, { error: '0 threads match' }]);
});

test('a box comment stores its shot beside the store and serves it back; a delete removes it', async () => {
  const tab = await listen('ws');
  const { frames, socket } = tab;
  const pixels = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const shot = `data:image/png;base64,${Buffer.from(pixels).toString('base64')}`;
  const status = async (path: string): Promise<number> => {
    const response = await get(`${base}${path}`);
    return response.status;
  };
  const move = async (detail: object): Promise<void> => {
    const count = frames.length;
    socket.send(JSON.stringify(detail));
    await until(() => frames.length > count);
  };
  const open = async (extra: object): Promise<Wired> =>
    opening(tab, { page: '/s', selector: 'h1', text: 'look', x: 1, y: 2, ...extra });
  const boxed = await open({ height: 5, shot, width: 5 });
  const fake = await open({ shot: 'data:text/html;base64,PGI+' });
  const plain = await open({});
  const url = `/__hud/shot/${boxed.id}.png`;
  const file = Bun.file(`${store.name}.shots/${boxed.id}.png`);
  expect([boxed.shot, fake.shot, plain.shot]).toEqual([url, undefined, undefined]);
  expect(frames.at(-1)).not.toContain('base64');
  expect(new Uint8Array(await file.arrayBuffer())).toEqual(pixels);
  const served = await get(`${base}${url.slice(1)}`);
  expect([served.status, served.headers.get('content-type')]).toEqual([200, 'image/png']);
  expect(new Uint8Array(await served.arrayBuffer())).toEqual(pixels);
  const refused = await Promise.all(
    [
      `__hud/shot/${fake.id}.png`,
      `__hud/shot/${crypto.randomUUID()}.png`,
      '__hud/shot/..%2F..%2Fpage.css.png',
      '__hud/shot/%2e%2e%2fstate%2fhud%2fx.png',
    ].map(async (path) => status(path)),
  );
  expect(refused).toEqual([404, 404, 404, 404]);
  // a file no thread points at is not served
  await Bun.write(`${store.name}.shots/${plain.id}.png`, 'x');
  expect(await status(`__hud/shot/${plain.id}.png`)).toBe(404);
  await move({ id: boxed.id, name: 'delete' });
  expect([await file.exists(), await status(url.slice(1))]).toEqual([false, 404]);
  await move({ id: plain.id, name: 'delete' });
  await move({ id: fake.id, name: 'delete' });
  socket.close();
});

const inspectOf = async (): Promise<unknown[]> => {
  const listed = parse(await text('__hud/threads'));
  return listed.filter((found) => found.page === '/i').map((found) => found.inspect);
};

test('a comment stores the state its page attached; a re-pin replaces it', async () => {
  const tab = await listen('ws');
  const { frames, socket } = tab;
  const move = async (detail: object): Promise<void> => {
    const count = frames.length;
    socket.send(JSON.stringify(detail));
    await until(() => frames.length > count);
  };
  const { id } = await opening(tab, {
    inspect: { camera: { zoom: 2 } },
    page: '/i',
    selector: 'h1',
    text: 'look',
    x: 1,
    y: 2,
  });
  const plain = await opening(tab, { page: '/i', selector: 'h1', text: 'bare', x: 1, y: 2 });
  const stored = await saved();
  expect(await inspectOf()).toEqual([{ camera: { zoom: 2 } }, undefined]);
  expect(stored.find((found) => found.id === id)?.inspect).toEqual({ camera: { zoom: 2 } });
  await move({ id, inspect: { picked: 'node' }, name: 'anchor', selector: 'p', x: 3, y: 4 });
  expect(await inspectOf()).toEqual([{ picked: 'node' }, undefined]);
  await move({ id, name: 'anchor', selector: 'h1', x: 3, y: 4 });
  expect(await inspectOf()).toEqual([undefined, undefined]);
  const after = await saved();
  expect(after.find((found) => found.id === plain.id)).not.toHaveProperty('inspect');
  await move({ id, name: 'delete' });
  await move({ id: plain.id, name: 'delete' });
  socket.close();
});

// a write of `<hud-link>`: the JSON as text, answered by its status and whatever body came with it
const write = async (body: object): Promise<[number, string]> => {
  const response = await get(`${base}__hud/link`, { body: JSON.stringify(body), method: 'POST' });
  return [response.status, await response.text()];
};
const parseFrame: (text: string) => Kept = JSON.parse;
const figure = { heading: 'Data root', label: 'Five stations', selector: 'img', tag: 'img' };

test("the new element's `open` carries a box's `image`, a PNG data URL the server stashes beside the store, the thread carrying its URL, and the page's `inspect`, stored as is; an `anchor`'s `inspect` replaces it; the old wire says the image as `shot`; a malformed one of either is 400", async () => {
  const page = await listen('link?page=/attached');
  const pixels = Uint8Array.from([137, 80, 78, 71]);
  const image = `data:image/png;base64,${Buffer.from(pixels).toString('base64')}`;
  const id = crypto.randomUUID();
  const fields = { context: figure, id, page: '/attached', text: 'this box' };
  const open = { ...fields, action: 'open', height: 5, image, inspect: { camera: 2 }, width: 5 };
  const malformed = await Promise.all(
    [
      { ...open, image: 'data:text/html;base64,PGI+' },
      { ...open, image: 5 },
      { ...open, inspect: 'camera' },
      { ...open, inspect: [2] },
      { ...open, action: 'anchor', image: undefined, inspect: 2 },
    ].map(async (body) => write(body)),
  );
  expect(malformed).toEqual(malformed.map(() => [400, '']));
  expect(await write(open)).toEqual([204, '']);
  await until(() => page.frames.length === 2);
  const url = `/__hud/shot/${id}.png`;
  expect(parseFrame(page.frames[1]!)).toMatchObject({ image: url, inspect: { camera: 2 } });
  expect(new Uint8Array(await Bun.file(`${store.name}.shots/${id}.png`).arrayBuffer())).toEqual(
    pixels,
  );
  const served = await get(`${base}${url.slice(1)}`);
  expect(served.status).toBe(200);
  const wired = parse(await text('__hud/threads')).find((found) => found.id === id);
  expect([wired?.shot, wired && 'image' in wired]).toEqual([url, false]);
  expect(
    await write({ ...fields, action: 'anchor', inspect: { picked: 'node' }, left: 1, top: 2 }),
  ).toEqual([204, '']);
  await until(() => page.frames.length === 3);
  expect(parseFrame(page.frames[2]!)).toMatchObject({ image: url, inspect: { picked: 'node' } });
  expect(await write({ ...fields, action: 'anchor', left: 1, top: 2 })).toEqual([204, '']);
  await until(() => page.frames.length === 4);
  expect(parseFrame(page.frames[3]!)).not.toHaveProperty('inspect');
  // an open with no image stashes nothing, and a write that opens nothing stashes none it carries
  const plain = crypto.randomUUID();
  expect(await write({ ...fields, action: 'open', id: plain })).toEqual([204, '']);
  const stray = crypto.randomUUID();
  expect(await write({ ...fields, action: 'read', id: stray, image })).toEqual([404, '']);
  expect(await Bun.file(`${store.name}.shots/${stray}.png`).exists()).toBe(false);
  await until(() => page.frames.length === 5);
  expect(parseFrame(page.frames[4]!)).not.toHaveProperty('image');
  expect(await write({ action: 'delete', id, page: '/attached' })).toEqual([204, '']);
  expect(await write({ action: 'delete', id: plain, page: '/attached' })).toEqual([204, '']);
  expect(await Bun.file(`${store.name}.shots/${id}.png`).exists()).toBe(false);
  page.socket.close();
});

test("the new element's socket is its page's alone: the page's state on connect, then each change as that thread, whole, as the store holds it; a write is a POST answered 204, and one sent again adds nothing", async () => {
  const page = await listen('link?page=/door');
  const other = await listen('link?page=/elsewhere');
  const bare = await listen('link');
  const old = await listen('ws');
  const taken = async (body: object, count = page.frames.length + 1): Promise<Kept> => {
    expect(await write({ ...body, page: '/door' })).toEqual([204, '']);
    await until(() => page.frames.length === count);
    return parseFrame(page.frames.at(-1)!);
  };
  const again = async (body: object): Promise<void> => {
    await taken(body, page.frames.length);
    await Bun.sleep(30);
  };
  expect([page.frames, other.frames, bare.frames]).toEqual([['[]'], ['[]'], ['[]']]);

  // the page makes the thread's id, and the opening message has it
  const id = crypto.randomUUID();
  const opened = await taken({ action: 'open', context: figure, id, text: 'hello' });
  expect(opened).toMatchObject({
    context: figure,
    id,
    messages: [{ author: 'user', id, text: 'hello' }],
    page: '/door',
    read: false,
    status: 'open',
    turn: 'agent',
  });
  expect(Object.keys(opened).filter((key) => wireOnly.has(key))).toEqual([]);
  // the old way in hears of it in its own shape, a thread pinned to no point on the middle of its element
  await until(() => old.frames.at(-1)!.includes(id));
  expect(parse(old.frames.at(-1)!).find((found) => found.id === id)).toMatchObject({
    context: 'img "Five stations" · under "Data root"',
    selector: 'img',
    state: 'open.waiting.queued',
    x: 50,
    y: 50,
  });
  const count = page.frames.length;
  await again({ action: 'open', context: figure, id, text: 'hello, again' });
  const stored = await saved();
  expect(stored.filter((found) => found.id === id).map(({ messages }) => messages.length)).toEqual([
    1,
  ]);

  // a reply goes under the id the page made; sent again it adds nothing
  const message = crypto.randomUUID();
  const replied = await taken({ action: 'reply', id, message, text: 'more' });
  expect(replied.messages.map((found) => [found.id, found.text])).toEqual([
    [id, 'hello'],
    [message, 'more'],
  ]);
  await again({ action: 'reply', id, message, text: 'more, again' });
  const edited = await taken({ action: 'edit', id, message, text: 'more!' });
  expect(edited.messages[1]).toMatchObject({ id: message, text: 'more!' });
  expect(edited.messages[1]?.edited).toBeDefined();
  expect(page.frames.length).toBe(count + 2);

  // the agent's routes reach the socket, its reply under an id the server makes
  await post('read', { id });
  await post('reply', { id, text: 'answer' });
  await until(() => page.frames.length === count + 4);
  const answered = parseFrame(page.frames.at(-1)!);
  expect(answered).toMatchObject({ read: false, turn: 'user' });
  expect(answered.messages[2]?.id).toMatch(/^[\da-f-]{36}$/u);

  // a refusal is its status and an empty body: 404 for a thread the store does not hold, by its whole id, or an edit
  // of a message the thread lacks; 409 for an edit of the agent's message or a write the machine refuses
  await taken({ action: 'read', id });
  expect(
    await Promise.all(
      [
        { action: 'resolve', id: 'nope' },
        { action: 'resolve', id: id.slice(0, 8) },
        { action: 'edit', id, message: 'nope', text: 'x' },
        { action: 'edit', id, message: answered.messages[2]?.id, text: 'x' },
        { action: 'read', id },
        { action: 'unheard of', id },
      ].map(async (body) => write({ ...body, page: '/door' })),
    ),
  ).toEqual([
    [404, ''],
    [404, ''],
    [404, ''],
    [409, ''],
    [409, ''],
    [409, ''],
  ]);
  // a write whose page is not its thread's is 404, a thread that page does not hold: nothing changes, whatever the
  // action, an `open` under the thread's id included
  const held = await store.text();
  const elsewhere = [
    { action: 'resolve', id },
    { action: 'delete', id },
    { action: 'read', id },
    { action: 'reply', id, message: crypto.randomUUID(), text: 'from afar' },
    { action: 'edit', id, message: id, text: 'from afar' },
    { action: 'anchor', context: figure, id, left: 1, top: 2 },
    { action: 'open', context: figure, id, text: 'from afar' },
  ];
  expect(
    await Promise.all(elsewhere.map(async (body) => write({ ...body, page: '/elsewhere' }))),
  ).toEqual(elsewhere.map(() => [404, '']));
  expect(await store.text()).toBe(held);
  // a malformed body is 400 and stores nothing: not JSON, not an object, or without a field its action uses, each of
  // its type: `action`, `id` and `page` strings, an `open`'s or an `anchor`'s whole `context`, an `anchor`'s point
  // and an `open`'s point or box finite numbers, an `edit`'s or a `reply`'s `message` and `text` strings
  const fresh = crypto.randomUUID();
  const untouched = await store.text();
  const reply = { action: 'reply', id, message: crypto.randomUUID(), page: '/door', text: 'x' };
  const open = { action: 'open', context: figure, id: fresh, page: '/door', text: 'x' };
  const anchor = { action: 'anchor', context: figure, id, left: 1, page: '/door', top: 2 };
  const bodies = [
    'not json',
    '',
    'null',
    '"open"',
    '[{"action":"read"}]',
    `{"action":"anchor","context":${JSON.stringify(figure)},"id":"${id}","left":1e999,"page":"/door","top":2}`,
    `{"action":"open","context":${JSON.stringify(figure)},"id":"${fresh}","page":"/door","text":"x","width":1e999}`,
    ...[
      { ...open, context: undefined },
      { ...open, context: 'img' },
      { ...open, context: [figure] },
      { ...open, context: {} },
      { ...open, context: { ...figure, selector: undefined } },
      { ...open, context: { ...figure, heading: 5 } },
      { ...open, text: undefined },
      { ...open, id: [fresh] },
      { ...open, page: undefined },
      { ...open, left: '1' },
      { ...open, top: { percent: 2 } },
      { ...open, width: [4] },
      { ...open, height: '3' },
      { ...anchor, context: undefined },
      { ...anchor, left: '1' },
      { ...anchor, top: [2] },
      { ...reply, text: 5 },
      { ...reply, message: undefined },
      { ...reply, action: 'edit', message: 5 },
      { ...reply, action: 'edit', text: undefined },
      { action: 'read', id: [id], page: '/door' },
      { action: 'read', id },
      { action: ['read'], id, page: '/door' },
      { id, page: '/door' },
    ].map((body) => JSON.stringify(body)),
  ];
  const malformed = await Promise.all(
    bodies.map(async (body) => {
      const response = await get(`${base}__hud/link`, { body, method: 'POST' });
      return [response.status, await response.text()];
    }),
  );
  expect(malformed).toEqual(bodies.map(() => [400, '']));
  expect(await store.text()).toBe(untouched);
  await Bun.sleep(30);
  expect(page.frames.length).toBe(count + 5);

  // an anchor re-pins by the element's context and a point on it; what the old layer keeps beside them stays
  old.socket.send(
    JSON.stringify({
      context: 'h1 "Docs"',
      height: 3,
      id,
      name: 'anchor',
      page: '/door',
      selector: 'h1',
      width: 4,
      x: 7,
      y: 8,
    }),
  );
  await until(() => page.frames.length === count + 6);
  expect(parseFrame(page.frames.at(-1)!)).toMatchObject({
    context: { label: 'Docs', selector: 'h1', tag: 'h1' },
    height: 3,
    left: 7,
    top: 8,
    width: 4,
  });
  const moved = await taken({ action: 'anchor', context: figure, id, left: 12, top: 34 });
  expect(moved).toMatchObject({ context: figure, height: 3, left: 12, top: 34, width: 4 });
  await until(() => old.frames.at(-1)!.includes('"x":12'));
  expect(parse(old.frames.at(-1)!).find((found) => found.id === id)).toMatchObject({
    selector: 'img',
    x: 12,
    y: 34,
  });

  // a thread on another page never reaches this page's socket, whichever way in made or moved it
  old.socket.send(
    JSON.stringify({ name: 'open', page: '/elsewhere', selector: 'p', text: 'there', x: 1, y: 2 }),
  );
  await until(() => other.frames.length === 2);
  const there = parseFrame(other.frames[1]!);
  expect(there).toMatchObject({
    context: { label: '', selector: 'p', tag: '' },
    left: 1,
    messages: [{ id: there.id }],
    top: 2,
  });
  await post('read', { id: there.id });
  await until(() => other.frames.length === 3);

  // a write is the user's move, as the old socket's is: its watch line, which reads nothing
  const watcher = await listen('watch');
  const second = crypto.randomUUID();
  // an open carries the point it was aimed at, or the box: stored on the thread as sent
  const aim = { height: 3.5, left: 10, top: 20, width: 4 };
  const watched = await taken({
    action: 'open',
    context: figure,
    id: second,
    text: 'hi\nthere',
    ...aim,
  });
  expect(watched).toMatchObject({ ...aim, read: false });
  const resolved = await taken({ action: 'resolve', id });
  expect(resolved.status).toBe('resolved');
  expect(await taken({ action: 'reopen', id })).toMatchObject({
    read: false,
    status: 'open',
    turn: 'agent',
  });
  await taken({ action: 'reply', id, message: crypto.randomUUID(), text: 'last' });
  await until(() => watcher.frames.at(-1) === `status ${id.slice(0, 8)} open`);
  expect(watcher.frames.slice(-2)).toEqual([
    `comment ${second.slice(0, 8)} /door img "Five stations" · under "Data root" | hi there`,
    `status ${id.slice(0, 8)} open`,
  ]);

  // a delete, from any way in, is the page's state without the thread
  expect(await write({ action: 'delete', id, page: '/door' })).toEqual([204, '']);
  await until(() => page.frames.at(-1)!.startsWith('['));
  expect(parseKept(page.frames.at(-1)!).map((found) => found.id)).toEqual([second]);
  expect(watcher.frames.at(-1)).toBe(`status ${id.slice(0, 8)} open`);
  expect(await write({ action: 'delete', id, page: '/door' })).toEqual([404, '']);
  await post('delete', { id: second });
  await until(() => page.frames.at(-1) === '[]');
  old.socket.send(JSON.stringify({ id: there.id, name: 'delete' }));
  await until(() => other.frames.at(-1) === '[]');
  expect([other.frames.length, bare.frames]).toEqual([4, ['[]']]);
  expect(parse(old.frames.at(-1)!).some((found) => [id, second, there.id].includes(found.id))).toBe(
    false,
  );

  // nothing else rides the socket: a frame sent on it is not a move
  const before = await ids();
  page.socket.send(
    JSON.stringify({ name: 'open', page: '/door', selector: 'h1', text: 'x', x: 1, y: 2 }),
  );
  await Bun.sleep(30);
  expect([await ids(), page.frames.at(-1)]).toEqual([before, '[]']);
  for (const { socket } of [bare, old, other, page, watcher]) {
    socket.close();
  }
  await Bun.sleep(50);
});

test("`GET /__hud/link?pages` counts each page's open threads and those waiting on the user, `yours`, by page and sorted, with no thread in it: a resolved thread, and a page with none open, uncounted; any other GET of the way in is 404", async () => {
  const placed = ['/count-b', '/count-a', '/count-a', '/count-c'];
  const opened = placed.map(() => crypto.randomUUID());
  await Promise.all(
    opened.map(async (id, place) =>
      write({ action: 'open', context: figure, id, page: placed[place], text: 'counted' }),
    ),
  );
  const [answered] = opened;
  await post('read', { id: answered });
  await post('reply', { id: answered, text: 'yours now' });
  await write({ action: 'resolve', id: opened.at(-1), page: '/count-c' });
  const answer = await get(`${base}__hud/link?pages`);
  const counts = await answer.text();
  expect([answer.headers.get('cache-control'), counts.includes('/count-c')]).toEqual([
    'no-store',
    false,
  ]);
  expect(counts).toContain(
    '{"open":2,"page":"/count-a","yours":0},{"open":1,"page":"/count-b","yours":1}',
  );
  const others = await Promise.all(
    ['', '?page=/count-a'].map(async (search) => get(`${base}__hud/link${search}`)),
  );
  expect(others.map(({ status }) => status)).toEqual([404, 404]);
  await Promise.all(opened.map(async (id) => post('delete', { id })));
});

const spoken = 'img "Five stations" · under "Data root"';
// a write of the page `/n`, taken
const said = async (body: object): Promise<void> => {
  expect(await write({ ...body, page: '/n' })).toEqual([204, '']);
};
// a new thread on `/n`, its id
const begun = async (words: string): Promise<string> => {
  const id = crypto.randomUUID();
  await said({ action: 'open', context: figure, id, text: words });
  return id;
};

test('a watch hears the user’s news alone, from any way in: a thread opened, a word or a reopen that leaves a read or resolved thread waiting on the agent, unread; a word on a thread still unread, a resolve, a re-pin, a delete and the agent’s own moves say nothing', async () => {
  const old = await listen('ws');
  const watcher = await listen('watch');
  const start = watcher.frames.length;
  const id = await begun('first');
  const short = id.slice(0, 8);
  const [more, back] = [crypto.randomUUID(), crypto.randomUUID()];
  // still waiting on the agent's read: its words say nothing more
  await said({ action: 'reply', id, message: more, text: 'more' });
  await said({ action: 'edit', id, message: id, text: 'first!' });
  await post('read', { id });
  await post('status', { id, text: 'looking' });
  // read: a reply is news, and after the next read an edit is, the opening message's as a comment
  await said({ action: 'reply', id, message: crypto.randomUUID(), text: 'again' });
  await post('read', { id });
  await said({ action: 'edit', id, message: id, text: 'opening,\nedited' });
  await post('read', { id });
  await post('reply', { id, text: 'answer' });
  await said({ action: 'read', id });
  // waiting on the user: an edit hands the agent the turn, unread
  await said({ action: 'edit', id, message: more, text: 'more!' });
  await said({ action: 'anchor', context: figure, id, left: 1, top: 2 });
  await said({ action: 'resolve', id });
  await said({ action: 'reopen', id });
  await said({ action: 'resolve', id });
  await said({ action: 'reply', id, message: back, text: 'back' });
  await post('read', { id });
  old.socket.send(JSON.stringify({ id, name: 'reply', text: 'the old way' }));
  const gone = await begun('soon gone');
  await said({ action: 'delete', id: gone });
  await until(() => watcher.frames.length === start + 8);
  await Bun.sleep(30);
  expect(watcher.frames.slice(start)).toEqual([
    `comment ${short} /n ${spoken} | first`,
    `reply ${short} /n | again`,
    `comment ${short} /n ${spoken} | opening, edited`,
    `reply ${short} /n | more!`,
    `status ${short} open`,
    `reply ${short} /n | back`,
    `reply ${short} /n | the old way`,
    `comment ${gone.slice(0, 8)} /n ${spoken} | soon gone`,
  ]);
  await post('delete', { id });
  for (const { socket } of [old, watcher]) {
    socket.close();
  }
  await Bun.sleep(50);
});

test('a watch’s backlog is one line per open thread waiting on the agent’s read: the line that left it unread, stored until the agent’s read, or with none that it is open; observer or actor, the lines read nothing', async () => {
  const before = await watch();
  // waiting on the agent, unread, two words in: the line that left it unread, the first
  const wordy = await begun('one');
  await said({ action: 'reply', id: wordy, message: crypto.randomUUID(), text: 'two' });
  // an edit of a message older than the agent's last: its own line, as it was heard
  const edited = await begun('old');
  await post('read', { id: edited });
  await post('reply', { id: edited, text: 'seen' });
  await said({ action: 'edit', id: edited, message: edited, text: 'old, edited' });
  // read, then spoken to again: the new line replaces the read one's
  const again = await begun('once');
  await post('read', { id: again });
  await said({ action: 'reply', id: again, message: crypto.randomUUID(), text: 'twice' });
  // resolved by the user while unread, then opened by the agent: the line it was resolved under is gone
  const stale = await begun('resolved unread');
  await said({ action: 'resolve', id: stale });
  await post('open', { id: stale });
  // resolved and opened again after the agent's last word: no word to send
  const roused = await begun('roused');
  await post('read', { id: roused });
  await post('reply', { id: roused, text: 'done' });
  await said({ action: 'resolve', id: roused });
  await said({ action: 'reopen', id: roused });
  // read by the agent, waiting on the user, and resolved: nothing
  const read = await begun('read');
  await post('read', { id: read });
  const answered = await begun('answered');
  await post('read', { id: answered });
  await post('reply', { id: answered, text: 'yes' });
  const closed = await begun('closed');
  await said({ action: 'resolve', id: closed });
  // opened by the agent: waiting on its own read, no line of the user's left it so
  const reopened = await begun('agent opens');
  await post('read', { id: reopened });
  await post('resolve', { id: reopened });
  expect([
    await post('open', { id: read }),
    await post('open', { id: 'nope' }),
    await post('open', { id: reopened }),
  ]).toMatchObject([
    [409, { error: 'agent.open not taken in open.waiting.read' }],
    [404, { error: '0 threads match' }],
    [200, { id: reopened, state: 'open.waiting.queued', status: 'open' }],
  ]);
  const lines = [
    `comment ${wordy.slice(0, 8)} /n ${spoken} | one`,
    `comment ${edited.slice(0, 8)} /n ${spoken} | old, edited`,
    `reply ${again.slice(0, 8)} /n | twice`,
    `status ${stale.slice(0, 8)} open`,
    `status ${roused.slice(0, 8)} open`,
    `status ${reopened.slice(0, 8)} open`,
  ];
  const observer = await listen('watch');
  const actor = await listen('watch?token=backlog');
  expect([observer.frames, actor.frames]).toEqual([
    [...before, ...lines],
    [...before, ...lines],
  ]);
  const stored = await saved();
  expect(
    [wordy, roused, reopened].map((id) => stored.find((found) => found.id === id)?.read),
  ).toEqual([false, false, false]);
  // the line is stored on the thread, and the agent's read clears it
  const newsOf = async (): Promise<unknown[]> => {
    const threads: { id: string; news?: string }[] = await saved();
    return [wordy, read].map((id) => threads.find((found) => found.id === id)?.news);
  };
  expect(await newsOf()).toEqual([lines[0], undefined]);
  await post('read', { id: wordy }, 'backlog');
  expect(await newsOf()).toEqual([undefined, undefined]);
  expect(await watch()).toEqual([...before, ...lines.slice(1)]);
  await Promise.all(
    [wordy, edited, again, stale, roused, read, answered, closed, reopened].map(async (id) =>
      post('delete', { id }, 'backlog'),
    ),
  );
  for (const { socket } of [actor, observer]) {
    socket.close();
  }
  await Bun.sleep(50);
});

test('a re-pin by the user, from either way in, is `moved` until the agent’s next read, which returns and clears it; the agent’s own move re-pins by the whole context and sets none', async () => {
  const old = await listen('ws');
  const page = await listen('link?page=/n');
  const watcher = await listen('watch');
  const id = await begun('pin me');
  const kept = async (): Promise<Kept & { moved?: boolean }> => {
    const stored = await saved();
    return stored.find((found) => found.id === id)!;
  };
  // the thread's own line lands before the count the rest is read from
  await until(() => watcher.frames.at(-1)?.endsWith('| pin me') === true);
  const start = watcher.frames.length;
  expect(await kept()).not.toHaveProperty('moved');
  await said({ action: 'anchor', context: figure, id, left: 12, top: 34 });
  expect(await kept()).toMatchObject({ left: 12, moved: true, top: 34 });
  expect(await post('read', { id })).toMatchObject([200, { moved: true, x: 12, y: 34 }]);
  expect(await kept()).not.toHaveProperty('moved');
  // the old socket's re-pin too; a read the machine refuses clears nothing
  old.socket.send(JSON.stringify({ id, name: 'anchor', page: '/n', selector: 'h1', x: 5, y: 6 }));
  await until(() => page.frames.at(-1)!.includes('"moved":true'));
  expect(await post('read', { id })).toEqual([
    409,
    { error: 'agent.read not taken in open.waiting.read' },
  ]);
  await said({ action: 'reply', id, message: crypto.randomUUID(), text: 'see?' });
  const [status, body] = await post('read', { id });
  expect([status, body]).toMatchObject([200, { moved: true, selector: 'h1', x: 5, y: 6 }]);
  await said({ action: 'reply', id, message: crypto.randomUUID(), text: 'nothing moved' });
  const [, unmoved] = await post('read', { id });
  expect(unmoved).not.toHaveProperty('moved');

  // the agent's move: the whole context and the point, on the page's socket like any change, and no `moved`
  const heading = { heading: 'Docs', label: 'Data root', selector: 'h2', tag: 'h2' };
  expect(
    await post('move', { context: heading, id: id.slice(0, 8), left: 70, top: 80 }),
  ).toMatchObject([
    200,
    { context: 'h2 "Data root" · under "Docs"', selector: 'h2', x: 70, y: 80 },
  ]);
  await until(() => page.frames.at(-1)!.includes('"left":70'));
  expect(await kept()).toMatchObject({ context: heading, left: 70, top: 80 });
  expect(await kept()).not.toHaveProperty('moved');
  // a resolved thread takes no move, nor does one the store does not hold
  await post('resolve', { id });
  expect([
    await post('move', { context: heading, id, left: 1, top: 2 }),
    await post('move', { context: heading, id: 'nope' }),
  ]).toEqual([
    [409, { error: 'agent.move not taken in resolved' }],
    [404, { error: '0 threads match' }],
  ]);
  await post('open', { id });
  // a malformed body is 400 and moves nothing: not JSON, not an object, no `id` string, `text` or a point of another
  // type, and a move without its whole context
  const bodies = [
    ['move', { id, left: 1, top: 2 }],
    ['move', { context: 'h2', id, left: 1, top: 2 }],
    ['move', { context: {}, id }],
    ['move', { context: { ...heading, tag: 5 }, id }],
    ['move', { context: heading, id, left: '1' }],
    ['read', { context: {}, id }],
    ['read', { id: [id] }],
    ['read', {}],
    ['read', [id]],
    ['reply', { id, text: 5 }],
    ['status', 'on it'],
  ] as const;
  const malformed = await Promise.all(bodies.map(async ([path, sent]) => post(path, sent)));
  const raw = await get(`${base}__hud/read`, { body: 'not json', method: 'POST' });
  expect([...malformed, [raw.status, await raw.json()]]).toEqual(
    Array.from({ length: bodies.length + 1 }, () => [400, { error: 'malformed body' }]),
  );
  expect(await kept()).toMatchObject({ context: heading, left: 70, read: false, top: 80 });
  // none of it is news
  await until(() => watcher.frames.length === start + 2);
  expect(watcher.frames.slice(start)).toEqual([
    `reply ${id.slice(0, 8)} /n | see?`,
    `reply ${id.slice(0, 8)} /n | nothing moved`,
  ]);
  await post('delete', { id });
  for (const { socket } of [old, page, watcher]) {
    socket.close();
  }
  await Bun.sleep(50);
});

const allowedOrigin = 'http://allowed.example';
// a request to `path` under `headers`, a page's `origin` among them: its status, the origin its answer names and
// its `Vary`
const crossed = async (
  path: string,
  headers: Record<string, string>,
  body?: string,
): Promise<string> => {
  const response = await get(
    `${base}${path}`,
    body === undefined ? { headers } : { body, headers, method: 'POST' },
  );
  await response.text();
  const named = response.headers.get('access-control-allow-origin') ?? 'none';
  return `${response.status} ${named} ${response.headers.get('vary') ?? 'none'}`;
};

test('a page of an allowed origin reaches the new element’s way in, its POST answered by that origin’s name and its socket opened; everything else, and every other origin, keeps the same-origin gate', async () => {
  const id = crypto.randomUUID();
  const body = (action: string): string =>
    JSON.stringify({ action, context: figure, id, page: '/cors', text: 'from afar' });
  const from = { origin: allowedOrigin };
  // taken or refused, the answer names the origin, each of the list by its own
  expect([
    await crossed('__hud/link', from, body('open')),
    await crossed('__hud/link', { origin: 'https://other.example' }, body('read')),
    await crossed('__hud/link', { origin: own }, body('resolve')),
    await crossed('__hud/link', { origin: foreign }, body('reopen')),
    await crossed('__hud/link', { origin: `${allowedOrigin}:81` }, body('reopen')),
  ]).toEqual([
    `204 ${allowedOrigin} Origin`,
    '409 https://other.example Origin',
    '204 none none',
    '403 none none',
    '403 none none',
  ]);
  expect([
    await opens('__hud/link?page=/cors', allowedOrigin),
    await opens('__hud/link?page=/cors', foreign),
    await opens('__hud/ws', allowedOrigin),
    await opens('__hud/watch', allowedOrigin),
    await opens('__hud/reload', allowedOrigin),
  ]).toEqual([true, false, false, false, false]);
  // its count of the pages too, a simple GET answered by that origin's name; never to any other origin
  expect([
    await crossed('__hud/link?pages', from),
    await crossed('__hud/link?pages', { origin: foreign }),
  ]).toEqual([`200 ${allowedOrigin} Origin`, '403 none none']);
  // the Host is still the server's own, and nothing but the way in is opened: its GET, the agent's routes, a page
  expect([
    await crossed('__hud/link', { ...from, host: 'evil.example' }, body('reopen')),
    await crossed('__hud/link', from),
    await crossed('__hud/threads', from),
    await crossed('__hud/delete', from, `{"id":"${id}"}`),
    await crossed('', from),
  ]).toEqual(['403 none none', '403 none none', '403 none none', '403 none none', '403 none none']);
  expect(await post('delete', { id })).toMatchObject([200, { status: 'resolved' }]);
  await Bun.sleep(30);
});
