import { afterAll, expect, spyOn, test } from 'bun:test';
import type { Thread } from './protocol.js';

const { chmodSync, mkdtempSync, statSync } = process.getBuiltinModule('node:fs');
const { tmpdir } = process.getBuiltinModule('node:os');

const get = fetch;
const directory = mkdtempSync(`${tmpdir()}/hud-`);
const pages = `${directory}/docs`;
const parseKept: (text: string) => Thread[] = JSON.parse;
const parseFrame: (text: string) => Thread = JSON.parse;
// the fields of an older shape, which the store and every way out never hold
const older = new Set(['selector', 'shot', 'state', 'x', 'y']);
const backlog: string[] = [];
await Bun.write(
  `${pages}/index.html`,
  `<html><body><p id="intro">Before any heading</p><h1>Docs</h1><h2>Data
  root</h2><img alt="Five stations" src="a.png"><button aria-label="Zoom">+</button></body></html>`,
);
await Bun.write(`${pages}/page.css`, 'p {}');
Bun.env['XDG_STATE_HOME'] = `${directory}/state`;
// the state dir is watched too: the store written inside a watched dir must stay silent
Bun.argv.splice(
  2,
  Infinity,
  pages,
  '--port',
  '0',
  '--watch',
  `${directory}/state`,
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
const listen = async (path: string): Promise<{ frames: string[]; socket: WebSocket }> => {
  const frames: string[] = [];
  const socket = new WebSocket(`${base.replace('http', 'ws')}__hud/${path}`);
  socket.addEventListener('message', ({ data }) => {
    frames.push(String(data));
  });
  await until(() => socket.readyState === WebSocket.OPEN);
  await Bun.sleep(20);
  return { frames, socket };
};
const watch = async (): Promise<string[]> => {
  const { frames, socket } = await listen('watch');
  socket.close();
  return frames;
};
// every thread, as `GET /__hud/threads` says it
const listed = async (): Promise<Thread[]> => {
  const response = await get(`${base}__hud/threads`);
  return parseKept(await response.text());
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
// a write of `<hud-link>`: the JSON as text, answered by its status and whatever body came with it
const write = async (body: object): Promise<[number, string]> => {
  const response = await get(`${base}__hud/link`, { body: JSON.stringify(body), method: 'POST' });
  return [response.status, await response.text()];
};
const saved = async (): Promise<Thread[]> => parseKept(await store.text());
const ids = async (): Promise<string[]> => {
  const threads = await saved();
  return threads.map(({ id }) => id);
};
// a thread as `GET /__hud/threads` says it
const served = async (id: string): Promise<Thread | undefined> => {
  const threads = await listed();
  return threads.find((found) => found.id === id);
};
const figure = { heading: 'Data root', label: 'Five stations', selector: 'img', tag: 'img' };
const spoken = 'img "Five stations" · under "Data root"';
// a new thread on `page` under a fresh id, opened by the user on `context`: its id
const opening = async (page: string, words: string, context: object = figure): Promise<string> => {
  const id = crypto.randomUUID();
  expect(await write({ action: 'open', context, id, page, text: words })).toEqual([204, '']);
  return id;
};
// the user's writes on `page`, each answered by its status alone
const userOn =
  (page: string) =>
  async (body: object): Promise<number> => {
    const [status] = await write({ ...body, page });
    return status;
  };
// the agent's move `path` on thread `id`, with its words
const agent = async (path: string, id: string, words = 'agent'): Promise<[number, unknown]> =>
  post(path, { id, text: words });

afterAll(async () => {
  await server.stop(true);
});

/**
`path` as a browser asks for it: `dest` is its `Sec-Fetch-Dest`, `document` for the tab's own navigation.
*/
const loaded = async (path: string, destination: string): Promise<string> => {
  const response = await get(`${base}${path}`, { headers: { 'sec-fetch-dest': destination } });
  return `${response.headers.get('cache-control')} ${await response.text()}`;
};

test('serves the dir with <hud-link> injected, nothing cached; hud’s own routes are never framed', async () => {
  const responses = await Promise.all(
    ['', 'page.css', 'nope', '__hud/link.js'].map(async (path) => get(`${base}${path}`)),
  );
  const [page, css, , script] = await Promise.all(
    responses.map(async (response) => response.text()),
  );
  expect(log).toHaveBeenCalledWith(`${base} · watch ws://127.0.0.1:${server.port}/__hud/watch`);
  expect(page).toContain(
    '+</button><script data-server="/__hud/link" src="/__hud/link.js" type="module"></script>',
  );
  expect([css, script?.includes('"hud-link"')]).toEqual(['p {}', true]);
  expect(responses.map(({ headers, status }) => [status, headers.get('cache-control')])).toEqual([
    [200, 'no-store'],
    [200, 'no-store'],
    [404, 'no-store'],
    [200, 'no-store'],
  ]);
  expect(await loaded('__hud/threads', 'document')).toBe('no-store []');
});

const foreign = 'http://evil.example';
const own = base.slice(0, -1);
// Bun's WebSocket takes headers; lib DOM types its constructor without them
const construct: (target: typeof WebSocket, rest: [string, Bun.WebSocketOptions]) => WebSocket =
  Reflect.construct;
const opens = async (path: string, origin: string): Promise<boolean> => {
  const socket = construct(WebSocket, [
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
      statusOf('__hud/watch', { headers: { origin: foreign, upgrade: 'websocket' } }),
      statusOf('__hud/reload', { headers: { origin: foreign, upgrade: 'websocket' } }),
    ]),
  ).toEqual([403, 403, 403, 403, 403, 403, 403, 403]);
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
      opens('__hud/watch', foreign),
      opens('__hud/reload', foreign),
      opens('__hud/watch', own),
      opens('__hud/reload', own),
    ]),
  ).toEqual([false, false, true, true]);
  // the element's way in, its POST and its socket, is behind the same gate
  const read = { body: '{"action":"read","id":"nope","page":"/"}', method: 'POST' };
  expect([
    await statusOf('__hud/link', { ...read, headers: { origin: foreign } }),
    await statusOf('__hud/link', { ...read, headers: { origin: own } }),
    await opens('__hud/link?page=/', foreign),
    await opens('__hud/link?page=/', own),
  ]).toEqual([403, 404, false, true]);
  await Bun.sleep(30);
});

test('the store starts empty under XDG_STATE_HOME; a watch is sent one line per open thread waiting on the agent’s read, the line that left it unread', async () => {
  const [answered, waiting, closed] = [
    await opening('/', 'asked'),
    await opening('/', 'first\nline'),
    await opening('/', 'closed'),
  ];
  await post('read', { id: answered });
  await post('reply', { id: answered, text: 'answered' });
  await write({
    action: 'reply',
    id: waiting,
    message: crypto.randomUUID(),
    page: '/',
    text: 'again',
  });
  await write({ action: 'resolve', id: closed, page: '/' });
  // the line that left it unread, as stored: a later word on a thread still unread leaves it standing
  backlog.push(`comment ${waiting.slice(0, 8)} / ${spoken} | first line`);
  expect(await watch()).toEqual(backlog);
  // a line sent to a watch reads nothing: the thread waits on the agent's own read
  const threads = await listed();
  expect(threads.map(({ read, status, turn }) => [status, turn, read])).toEqual([
    ['open', 'user', false],
    ['open', 'agent', false],
    ['resolved', 'agent', false],
  ]);
});

test('the user’s writes persist and reach a watch; the agent’s routes answer with the thread as the store holds it, and `GET /__hud/threads` is the store', async () => {
  const { frames, socket: watcher } = await listen('watch');
  const page = await listen('link?page=/');
  const zoom = { heading: 'Data root', label: 'Zoom', selector: 'button', tag: 'button' };
  const intro = { label: 'Before any heading', selector: '#intro', tag: 'p' };
  const img = await opening('/', 'on\nimg');
  const button = await opening('/', 'on\nbutton', zoom);
  const lead = await opening('/', 'on\n#intro', intro);
  const [image, zoomed, led] = [img.slice(0, 8), button.slice(0, 8), lead.slice(0, 8)];
  const user = userOn('/');
  // a word on a thread still waiting on the agent's read, a resolve, a re-pin and a delete say nothing to the watch
  const heading = { label: 'Docs', selector: 'h1', tag: 'h1' };
  expect([
    await user({ action: 'reply', id: img, message: crypto.randomUUID(), text: 'more' }),
    await user({ action: 'resolve', id: img }),
    await user({ action: 'reopen', id: img }),
    await user({ action: 'anchor', context: heading, id: button, left: 7, top: 8 }),
    await user({ action: 'delete', id: lead }),
    await user({ action: 'delete', id: 'gone' }),
  ]).toEqual([204, 204, 204, 204, 204, 404]);
  await until(() => frames.length === backlog.length + 4);
  expect(frames).toEqual([
    ...backlog,
    `comment ${image} / ${spoken} | on img`,
    `comment ${zoomed} / button "Zoom" · under "Data root" | on button`,
    `comment ${led} / p "Before any heading" | on #intro`,
    `status ${image} open`,
  ]);
  const threads = await saved();
  expect(threads.find(({ id }) => id === button)).toMatchObject({
    context: heading,
    left: 7,
    moved: true,
    top: 8,
  });
  // the agent reads the store as it is: every thread, every field, as kept
  expect(await listed()).toEqual(threads);
  await post('read', { id: image });
  expect([
    await post('reply', { id: 'nope', text: 'x' }),
    await post('reply', { id: '', text: 'x' }),
    await post('reply', { id: image, text: 'agent says' }),
  ]).toMatchObject([
    [404, { error: '0 threads match' }],
    [409, { error: '5 threads match' }],
    [
      200,
      {
        context: figure,
        id: img,
        messages: [{}, { author: 'user' }, { author: 'agent', text: 'agent says' }],
        read: false,
        status: 'open',
        turn: 'user',
      },
    ],
  ]);
  await until(() => page.frames.at(-1)!.includes('agent says'));
  // the stored line is the one sent, as it was sent: before the re-pin
  expect(await watch()).toEqual([
    ...backlog,
    `comment ${zoomed} / button "Zoom" · under "Data root" | on button`,
  ]);
  await user({ action: 'reply', id: img, message: crypto.randomUUID(), text: 'after' });
  expect(await watch()).toContain(`reply ${image} / | after`);
  const [, waited] = backlog[0]!.split(' ', 2);
  await post('read', { id: waited });
  expect(await post('resolve', { id: waited })).toMatchObject([200, { status: 'resolved' }]);
  // the agent's own moves say nothing to the watch
  expect(frames.at(-1)).toBe(`reply ${image} / | after`);
  // the store, and so every way out, holds no field of an older shape
  const stored = await saved();
  expect(stored.flatMap((thread) => Object.keys(thread)).filter((key) => older.has(key))).toEqual(
    [],
  );
  // the opening message has its thread's id, and no two messages share one
  const made = stored.flatMap(({ messages }) => messages.map((message) => message.id));
  expect(stored.every(({ id, messages }) => messages[0]?.id === id)).toBe(true);
  expect(made.filter((id, index) => made.indexOf(id) !== index)).toEqual([]);
  expect(stored.map(({ read, status, turn }) => [status, turn, read])).toEqual([
    ['open', 'user', false],
    ['resolved', 'agent', true],
    ['resolved', 'agent', false],
    ['open', 'agent', false],
    ['open', 'agent', false],
  ]);
  page.socket.close();
  watcher.close();
  await Bun.sleep(50);
});

test('a changed file reaches the reload socket as its path, plain text: no frame on its join, and a frame sent on it is not a move', async () => {
  // a new directory is itself a change: events come in order, so a later file's frame says it has settled
  const settling = await listen('reload');
  await Bun.write(`${pages}/sub/page.css`, 'p {}');
  await Bun.write(`${pages}/settled.css`, 'p {}');
  await until(() => settling.frames.includes('settled.css'));
  settling.socket.close();
  const { frames, socket } = await listen('reload');
  expect(frames).toEqual([]);
  await Bun.write(`${pages}/.hidden.css`, 'x');
  await Bun.write(`${pages}/node_modules/x.js`, 'x');
  await Bun.write(`${pages}/sub/page.css`, 'p {}');
  await Bun.write(`${pages}/new.html`, '<p></p>');
  await until(() => frames.length === 2);
  await Bun.sleep(100);
  expect(frames).toEqual(['sub/page.css', 'new.html']);
  const before = await ids();
  socket.send(JSON.stringify({ action: 'open', context: figure, id: 'x', page: '/', text: 'x' }));
  await Bun.sleep(30);
  expect(await ids()).toEqual(before);
  // an event that leaves a file as its last frame found it (a write's late echo, a chmod) sends none
  chmodSync(`${pages}/new.html`, statSync(`${pages}/new.html`).mode);
  await Bun.write(`${pages}/mark.css`, 'p {}');
  await until(() => frames.includes('mark.css'));
  expect(frames.slice(2)).toEqual(['mark.css']);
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
  expect(frames.slice(3)).toEqual(['gone.css', 'gone.css', 'mark.css', 'gone.css']);
  socket.close();
});

// a thread's life as `GET /__hud/threads` says it: its status, whose turn, the receipt and the agent's activity
const life = async (id: string): Promise<unknown[]> => {
  const { activity, read, status, turn } = (await served(id))!;
  return [status, turn, read, activity];
};

test('threads move by the thread machine: receipts, refusals, edits and deletes', async () => {
  const user = userOn('/m');

  const id = await opening('/m', 'hi');
  expect(await life(id)).toEqual(['open', 'agent', false, undefined]);
  // the agent's first move on an unread thread is its read: a reply does not read for it
  expect(await agent('reply', id)).toEqual([
    409,
    { error: 'agent.reply not taken in waiting on agent · unread' },
  ]);
  await agent('read', id);
  expect(await life(id)).toEqual(['open', 'agent', true, undefined]);
  await agent('reply', id);
  expect(await life(id)).toEqual(['open', 'user', false, undefined]);
  // a status is work beside the turn: on the user's turn it moves no receipt
  await agent('status', id, 'one more thing');
  expect(await life(id)).toEqual(['open', 'user', false, 'one more thing']);
  expect(await user({ action: 'read', id })).toBe(204);
  expect(await life(id)).toEqual(['open', 'user', true, 'one more thing']);
  await agent('reply', id, 'and this');
  expect(await life(id)).toEqual(['open', 'user', false, undefined]);
  await user({ action: 'read', id });
  await user({ action: 'reply', id, message: crypto.randomUUID(), text: 'more' });
  expect(await life(id)).toEqual(['open', 'agent', false, undefined]);
  await agent('read', id);
  // the status is stored on the thread, blank falling back to "on it"
  await agent('status', id);
  expect(await life(id)).toEqual(['open', 'agent', true, 'agent']);
  await agent('status', id, 'planning');
  expect(await life(id)).toEqual(['open', 'agent', true, 'planning']);
  await agent('status', id, '');
  expect(await life(id)).toEqual(['open', 'agent', true, 'on it']);
  expect(await agent('read', id)).toEqual([
    409,
    { error: 'agent.read not taken in waiting on agent · read' },
  ]);
  // a move the machine does not take changes nothing
  const held = await store.text();
  expect(await user({ action: 'read', id })).toBe(409);
  expect(await store.text()).toBe(held);

  // the owner editing mid-status leaves the agent's status standing and hands the agent the turn, unread
  expect(await user({ action: 'edit', id, message: id, text: 'hello' })).toBe(204);
  expect(await life(id)).toEqual(['open', 'agent', false, 'on it']);
  await agent('read', id);
  const { messages } = (await served(id))!;
  expect(messages[0]).toMatchObject({ text: 'hello' });
  expect(messages[0]?.edited).toBeDefined();
  // the agent's message is not the user's to edit, and a message the thread lacks is none to edit
  expect([
    await user({ action: 'edit', id, message: messages[1]?.id, text: 'no' }),
    await user({ action: 'edit', id, message: 'nope', text: 'no' }),
  ]).toEqual([409, 404]);
  expect(messages.map((message) => message.text)).toEqual(['hello', 'agent', 'and this', 'more']);

  // leaving open ends the status with the work it marked
  await user({ action: 'resolve', id });
  expect(await life(id)).toEqual(['resolved', 'agent', true, undefined]);
  expect(await agent('reply', id)).toEqual([409, { error: 'agent.reply not taken in resolved' }]);
  await user({ action: 'reply', id, message: crypto.randomUUID(), text: 'again' });
  expect(await life(id)).toEqual(['open', 'agent', false, undefined]);
  // opening a resolved thread hands it to the agent, unread, whoever spoke last
  await agent('read', id);
  await agent('reply', id);
  await user({ action: 'resolve', id });
  await user({ action: 'reopen', id });
  expect(await life(id)).toEqual(['open', 'agent', false, undefined]);
  await user({ action: 'delete', id });
  expect(await served(id)).toBeUndefined();

  // on an unread thread the agent's status and resolve wait for its read
  const asked = await opening('/m', 'hi');
  expect([await agent('status', asked), await agent('resolve', asked)]).toEqual([
    [409, { error: 'agent.status not taken in waiting on agent · unread' }],
    [409, { error: 'agent.resolve not taken in waiting on agent · unread' }],
  ]);
  await agent('read', asked);
  await agent('resolve', asked);
  expect(await life(asked)).toEqual(['resolved', 'agent', true, undefined]);
  // the agent may delete too, answered with the thread it deleted, its status `deleted`
  expect(await agent('delete', asked)).toMatchObject([200, { id: asked, status: 'deleted' }]);
  expect(await served(asked)).toBeUndefined();
});

// the watch line of a thread opened on `/w`
const line = (id: string, words: string): string =>
  `comment ${id.slice(0, 8)} /w ${spoken} | ${words}`;

test('the first watch with a token is the actor and holds the lock until it drops: another actor is refused 409 and so is an agent’s move without the holder’s token, observers hear the same lines, and with no actor a move is taken', async () => {
  const held = [409, { error: 'the lock is held' }];
  // nobody watches: an agent's move is taken, with a token or none
  const alone = await opening('/w', 'nobody watches');
  expect([
    await post('read', { id: alone }, 'anyone'),
    await post('status', { id: alone, text: 'looking' }),
  ]).toMatchObject([
    [200, { read: true, turn: 'agent' }],
    [200, { activity: 'looking', read: true }],
  ]);
  const first = await opening('/w', 'before the actor');
  const actor = await listen('watch?token=one');
  const observer = await listen('watch');
  // each is sent the backlog; neither's line reads the thread
  expect(actor.frames.at(-1)).toBe(line(first, 'before the actor'));
  expect(observer.frames).toEqual(actor.frames);
  expect(await served(first)).toMatchObject({ read: false });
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
  const second = await opening('/w', 'while watched');
  await until(() => actor.frames.at(-1) === line(second, 'while watched'));
  await until(() => observer.frames.length === actor.frames.length);
  expect(observer.frames).toEqual(actor.frames);
  // a frame sent on a watch is not a move
  const before = await ids();
  observer.socket.send(JSON.stringify({ action: 'open', context: figure, id: 'x', page: '/w' }));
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
    [200, { status: 'deleted' }],
    [200, { status: 'deleted' }],
    [200, { status: 'deleted' }],
  ]);
  next.socket.close();
  observer.socket.close();
  await Bun.sleep(50);
  expect(await post('read', { id: 'nope' })).toEqual([404, { error: '0 threads match' }]);
});

test("an `open` carries a box's `image`, a PNG data URL the server stashes beside the store and serves back, the thread carrying its URL, and the page's `inspect`, stored as is; an `anchor`'s `inspect` replaces it; a delete removes the image; a malformed one is 400", async () => {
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
  expect(page.frames[1]).not.toContain('base64');
  expect(parseFrame(page.frames[1]!)).toMatchObject({ image: url, inspect: { camera: 2 } });
  const file = Bun.file(`${store.name}.shots/${id}.png`);
  expect(new Uint8Array(await file.arrayBuffer())).toEqual(pixels);
  const shot = await get(`${base}${url.slice(1)}`);
  expect([shot.status, shot.headers.get('content-type')]).toEqual([200, 'image/png']);
  expect(new Uint8Array(await shot.arrayBuffer())).toEqual(pixels);
  expect(await served(id)).toMatchObject({ image: url, inspect: { camera: 2 } });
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
  // only a thread's own image is served: never another id, a path out, or a file no thread points at
  await Bun.write(`${store.name}.shots/${plain}.png`, 'x');
  const refused = await Promise.all(
    [
      `__hud/shot/${plain}.png`,
      `__hud/shot/${crypto.randomUUID()}.png`,
      '__hud/shot/..%2F..%2Fpage.css.png',
      '__hud/shot/%2e%2e%2fstate%2fhud%2fx.png',
    ].map(async (path) => statusOf(path, {})),
  );
  expect(refused).toEqual([404, 404, 404, 404]);
  expect(await write({ action: 'delete', id, page: '/attached' })).toEqual([204, '']);
  expect(await write({ action: 'delete', id: plain, page: '/attached' })).toEqual([204, '']);
  expect([await file.exists(), await statusOf(url.slice(1), {})]).toEqual([false, 404]);
  page.socket.close();
});

test("the element's socket is its page's alone: the page's state on connect, then each change as that thread, whole, as the store holds it; a write is a POST answered 204, and one sent again adds nothing", async () => {
  const page = await listen('link?page=/door');
  const other = await listen('link?page=/elsewhere');
  const bare = await listen('link');
  const taken = async (body: object, count = page.frames.length + 1): Promise<Thread> => {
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
  expect(Object.keys(opened).filter((key) => older.has(key))).toEqual([]);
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

  // a refusal is its status and an empty body: 404 for a thread the store does not hold, by its whole id, or an edit of a message the thread lacks; 409 for an edit of the agent's message or a write the machine refuses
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

  // an anchor re-pins by the element's context and a point on it
  const moved = await taken({ action: 'anchor', context: figure, id, left: 12, top: 34 });
  expect(moved).toMatchObject({ context: figure, left: 12, moved: true, top: 34 });

  // a thread on another page never reaches this page's socket
  const there = crypto.randomUUID();
  expect(
    await write({ action: 'open', context: figure, id: there, page: '/elsewhere', text: 'there' }),
  ).toEqual([204, '']);
  await until(() => other.frames.length === 2);
  expect(parseFrame(other.frames[1]!)).toMatchObject({ id: there, messages: [{ id: there }] });
  await post('read', { id: there });
  await until(() => other.frames.length === 3);

  // a write is the user's move: its watch line, which reads nothing
  const watcher = await listen('watch');
  const second = crypto.randomUUID();
  // an open carries the point it was aimed at, or the box: stored on the thread as sent, and a re-pin keeps the box
  const aim = { height: 3.5, left: 10, top: 20, width: 4 };
  const watched = await taken({
    action: 'open',
    context: figure,
    id: second,
    text: 'hi\nthere',
    ...aim,
  });
  expect(watched).toMatchObject({ ...aim, read: false });
  expect(
    await taken({ action: 'anchor', context: figure, id: second, left: 1, top: 2 }),
  ).toMatchObject({ height: 3.5, left: 1, top: 2, width: 4 });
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
    `comment ${second.slice(0, 8)} /door ${spoken} | hi there`,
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
  expect(await write({ action: 'delete', id: there, page: '/elsewhere' })).toEqual([204, '']);
  await until(() => other.frames.at(-1) === '[]');
  expect([other.frames.length, bare.frames]).toEqual([4, ['[]']]);

  // nothing else rides the socket: a frame sent on it is not a move
  const before = await ids();
  page.socket.send(JSON.stringify({ action: 'open', context: figure, id: 'x', page: '/door' }));
  await Bun.sleep(30);
  expect([await ids(), page.frames.at(-1)]).toEqual([before, '[]']);
  for (const { socket } of [bare, other, page, watcher]) {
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

// a write of the page `/n`, taken
const said = async (body: object): Promise<void> => {
  expect(await write({ ...body, page: '/n' })).toEqual([204, '']);
};
// a new thread on `/n`, its id
const begun = async (words: string): Promise<string> => opening('/n', words);

test('a watch hears the user’s news alone: a thread opened, a word or a reopen that leaves a read or resolved thread waiting on the agent, unread; a word on a thread still unread, a resolve, a re-pin, a delete and the agent’s own moves say nothing', async () => {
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
  await said({ action: 'reply', id, message: crypto.randomUUID(), text: 'once more' });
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
    `reply ${short} /n | once more`,
    `comment ${gone.slice(0, 8)} /n ${spoken} | soon gone`,
  ]);
  await post('delete', { id });
  watcher.socket.close();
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
    [409, { error: 'agent.open not taken in waiting on agent · read' }],
    [404, { error: '0 threads match' }],
    [200, { id: reopened, read: false, status: 'open', turn: 'agent' }],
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
    const threads = await saved();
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
  actor.socket.close();
  observer.socket.close();
  await Bun.sleep(50);
});

test('a re-pin by the user is `moved` until the agent’s next read, which returns and clears it; the agent’s own move re-pins by the whole context and sets none', async () => {
  const page = await listen('link?page=/n');
  const watcher = await listen('watch');
  const id = await begun('pin me');
  // the thread's own line lands before the count the rest is read from
  await until(() => watcher.frames.at(-1)?.endsWith('| pin me') === true);
  const start = watcher.frames.length;
  expect(await served(id)).not.toHaveProperty('moved');
  await said({ action: 'anchor', context: figure, id, left: 12, top: 34 });
  expect(await served(id)).toMatchObject({ left: 12, moved: true, top: 34 });
  expect(await post('read', { id })).toMatchObject([200, { left: 12, moved: true, top: 34 }]);
  expect(await served(id)).not.toHaveProperty('moved');
  // a second re-pin; a read the machine refuses clears nothing
  const title = { label: 'Docs', selector: 'h1', tag: 'h1' };
  await said({ action: 'anchor', context: title, id, left: 5, top: 6 });
  expect(await post('read', { id })).toEqual([
    409,
    { error: 'agent.read not taken in waiting on agent · read' },
  ]);
  await said({ action: 'reply', id, message: crypto.randomUUID(), text: 'see?' });
  expect(await post('read', { id })).toMatchObject([
    200,
    { context: title, left: 5, moved: true, top: 6 },
  ]);
  await said({ action: 'reply', id, message: crypto.randomUUID(), text: 'nothing moved' });
  const [, unmoved] = await post('read', { id });
  expect(unmoved).not.toHaveProperty('moved');

  // the agent's move: the whole context and the point, on the page's socket like any change, and no `moved`
  const heading = { heading: 'Docs', label: 'Data root', selector: 'h2', tag: 'h2' };
  expect(
    await post('move', { context: heading, id: id.slice(0, 8), left: 70, top: 80 }),
  ).toMatchObject([200, { context: heading, left: 70, top: 80 }]);
  await until(() => page.frames.at(-1)!.includes('"left":70'));
  expect(await served(id)).toMatchObject({ context: heading, left: 70, top: 80 });
  expect(await served(id)).not.toHaveProperty('moved');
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
  expect(await served(id)).toMatchObject({ context: heading, left: 70, read: false, top: 80 });
  // none of it is news
  await until(() => watcher.frames.length === start + 2);
  expect(watcher.frames.slice(start)).toEqual([
    `reply ${id.slice(0, 8)} /n | see?`,
    `reply ${id.slice(0, 8)} /n | nothing moved`,
  ]);
  await post('delete', { id });
  page.socket.close();
  watcher.socket.close();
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

test('a page of an allowed origin reaches the element’s way in, its POST answered by that origin’s name and its socket opened; everything else, and every other origin, keeps the same-origin gate', async () => {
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
    await opens('__hud/watch', allowedOrigin),
    await opens('__hud/reload', allowedOrigin),
  ]).toEqual([true, false, false, false]);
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
  expect(await post('delete', { id })).toMatchObject([200, { status: 'deleted' }]);
  await Bun.sleep(30);
});
