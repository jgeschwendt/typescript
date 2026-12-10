import { afterAll, expect, spyOn, test } from 'bun:test';

const { mkdirSync, mkdtempSync } = process.getBuiltinModule('node:fs');
const { tmpdir } = process.getBuiltinModule('node:os');

const directory = mkdtempSync(`${tmpdir()}/hud-upstream-`);
const seen: string[] = [];
const closed: string[] = [];
const origins: string[] = [];
const origin = Bun.serve({
  fetch: async (request, bun) => {
    const { pathname, search } = new URL(request.url);
    if (request.headers.get('upgrade') === 'websocket') {
      seen.push(`WS ${pathname}${search}`);
      origins.push(request.headers.get('origin') ?? 'none');
      bun.upgrade(request);
      return new Response();
    }
    if (pathname === '/echo') {
      return Response.json({
        body: await request.text(),
        origin: request.headers.get('origin') ?? 'none',
        type: request.headers.get('content-type') ?? 'none',
      });
    }
    seen.push(`${request.method} ${pathname}${search}`);
    const routes: Record<string, () => Response> = {
      '/data.json': () => Response.json({ ok: true }),
      '/docs': () => new Response(undefined, { headers: { location: '/docs/' }, status: 308 }),
      '/docs/': () =>
        new Response('<html><body><p>docs</p></body></html>', {
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
    };
    return routes[pathname]?.() ?? new Response('gone', { status: 404 });
  },
  hostname: '127.0.0.1',
  port: 0,
  websocket: {
    close: () => {
      closed.push('upstream');
    },
    message: (socket, data) => {
      if (data === 'bye') {
        socket.close();
        return;
      }
      socket.send(data);
    },
  },
});
Bun.env['XDG_STATE_HOME'] = `${directory}/state`;
const watched = `${directory}/watched`;
mkdirSync(watched);
Bun.argv.splice(
  2,
  Infinity,
  `http://127.0.0.1:${origin.port}/ignored`,
  '--layer',
  'old',
  '--port',
  '0',
  '--watch',
  watched,
);
spyOn(console, 'log').mockReturnValue();
// serve.js reads argv once at import: this file needs `bun test --isolate`, a module registry of its own
const { server } = await import('./serve.js');
const base = server.url.href;
const get = async (path: string, init?: RequestInit): Promise<Response> =>
  fetch(`${base}${path}`, { redirect: 'manual', ...init });

afterAll(async () => {
  await server.stop(true);
  await origin.stop(true);
});

test('relays the upstream: html injected, other types untouched, redirects and 404s as sent', async () => {
  const [page, data, redirect, gone, head, client, slashes] = await Promise.all([
    get('docs/?a=1'),
    get('data.json'),
    get('docs'),
    get('nope'),
    get('docs/', { method: 'HEAD' }),
    get('__hud/client.js'),
    get('/x'),
  ]);
  expect(slashes.status).toBe(404);
  expect(await page.text()).toBe(
    '<html><body><p>docs</p><hud-link-old server></hud-link-old><script type="module" src="/__hud/client.js"></script></body></html>',
  );
  expect([
    page.status,
    page.headers.get('content-type'),
    page.headers.get('cache-control'),
  ]).toEqual([200, 'text/html; charset=utf-8', 'no-store']);
  expect([await data.json(), data.headers.get('content-type')]).toEqual([
    { ok: true },
    'application/json;charset=utf-8',
  ]);
  expect([redirect.status, redirect.headers.get('location')]).toEqual([308, '/docs/']);
  expect([gone.status, await gone.text()]).toEqual([404, 'gone']);
  expect(head.status).toBe(200);
  const script = await client.text();
  expect(script.includes('/__hud/ws')).toBe(true);
  expect(seen.toSorted((left, right) => left.localeCompare(right))).toEqual([
    'GET /data.json',
    'GET /docs',
    'GET /docs/?a=1',
    'GET /nope',
    'GET /x',
    'HEAD /docs/',
  ]);
});

test('the shell is served without asking the upstream, which sees the frame’s request on the same path', async () => {
  const before = seen.length;
  const shell = await get('docs/?a=2', { headers: { 'sec-fetch-dest': 'document' } });
  expect(await shell.text()).toContain('<hud-link-old server shell></hud-link-old>');
  expect(seen.slice(before)).toEqual([]);
  const page = await get('docs/?a=2', { headers: { 'sec-fetch-dest': 'iframe' } });
  expect([await page.text(), seen.slice(before)]).toEqual([
    '<html><body><p>docs</p><hud-link-old server></hud-link-old></body></html>',
    ['GET /docs/?a=2'],
  ]);
});

test('the default store is slugged from the upstream host:port', async () => {
  const socket = new WebSocket(`${base.replace('http', 'ws')}__hud/ws`);
  await new Promise((done) => {
    socket.addEventListener('open', done);
  });
  socket.send(JSON.stringify({ name: 'open', page: '/', selector: 'p', text: 'hi', x: 1, y: 2 }));
  const file = Bun.file(`${directory}/state/hud/127.0.0.1-${origin.port}.json`);
  await Bun.sleep(50);
  socket.close();
  expect(await file.exists()).toBe(true);
});

test('only --watch dirs are watched upstream; a change is a reload frame', async () => {
  const socket = new WebSocket(`${base.replace('http', 'ws')}__hud/ws`);
  const frames: string[] = [];
  socket.addEventListener('message', ({ data }) => {
    frames.push(String(data));
  });
  await Bun.sleep(50);
  await Bun.write(`${watched}/site.css`, 'p {}');
  await Bun.sleep(150);
  socket.close();
  expect(frames.slice(1)).toEqual(['{"reload":"site.css"}']);
});

const foreign = 'http://evil.example';
const own = base.slice(0, -1);

test('a relayed POST arrives with its body, content-type and the browser Origin', async () => {
  const [sent, bare] = await Promise.all([
    get('echo', {
      body: '{"a":1}',
      headers: { 'content-type': 'application/json', origin: own },
      method: 'POST',
    }),
    get('echo', { method: 'POST' }),
  ]);
  expect([await sent.json(), await bare.json()]).toEqual([
    { body: '{"a":1}', origin: own, type: 'application/json' },
    { body: '', origin: 'none', type: 'none' },
  ]);
});

// Bun's WebSocket takes headers; lib DOM types its constructor without them
const construct: (target: typeof WebSocket, rest: [string, Bun.WebSocketOptions]) => WebSocket =
  Reflect.construct;
const connect = async (path: string, headers: Record<string, string> = {}): Promise<WebSocket> => {
  const socket = construct(WebSocket, [`${base.replace('http', 'ws')}${path}`, { headers }]);
  socket.binaryType = 'arraybuffer';
  await new Promise((done) => {
    socket.addEventListener('open', done);
    socket.addEventListener('close', done);
  });
  return socket;
};
const next = async (socket: WebSocket): Promise<ArrayBuffer | string> => {
  const { promise, resolve } = Promise.withResolvers<ArrayBuffer | string>();
  socket.addEventListener(
    'message',
    ({ data }: MessageEvent<ArrayBuffer | string>) => {
      resolve(data);
    },
    { once: true },
  );
  return promise;
};

test('a relayed request or upgrade from a foreign Host or Origin is refused 403, never reaching the upstream', async () => {
  const refused = await Promise.all([
    get('data.json', { headers: { host: 'evil.example' } }),
    get('data.json', { headers: { origin: foreign } }),
    get('_next/hmr?id=9', { headers: { origin: foreign, upgrade: 'websocket' } }),
  ]);
  const socket = await connect('_next/hmr?id=9', { origin: foreign });
  expect([...refused.map(({ status }) => status), socket.readyState]).toEqual([
    403,
    403,
    403,
    WebSocket.CLOSED,
  ]);
  expect(seen.filter((line) => line.endsWith('id=9') || line === 'GET /data.json')).toEqual([
    'GET /data.json',
  ]);
});

test('a relayed upgrade carries the browser Origin upstream, none when the client sent none', async () => {
  origins.length = 0;
  const bare = await connect('_next/hmr?id=1');
  const browser = await connect('_next/hmr', { origin: own });
  // an echo back proves each upstream socket is up
  const echoes = Promise.all([next(bare), next(browser)]);
  bare.send('a');
  browser.send('b');
  expect([await echoes, origins]).toEqual([
    ['a', 'b'],
    ['none', own],
  ]);
  bare.close();
  browser.close();
});

test('a non-channel WebSocket upgrade is relayed: text, binary, and close both ways', async () => {
  const socket = await connect('_next/hmr?id=7');
  const text = next(socket);
  socket.send('hello');
  expect(await text).toBe('hello');
  const binary = next(socket);
  const bytes = new Uint8Array([1, 2, 3]);
  socket.send(bytes);
  expect(await binary).toEqual(bytes.buffer);
  expect(seen).toContain('WS /_next/hmr?id=7');
  // the upstream closing closes the tab's socket
  const ended = new Promise((done) => {
    socket.addEventListener('close', done);
  });
  socket.send('bye');
  await ended;
  // the tab closing closes the upstream's socket
  const before = closed.length;
  const second = await connect('_next/hmr?id=8');
  const echo = next(second);
  second.send('again');
  expect(await echo).toBe('again');
  second.close();
  await Bun.sleep(100);
  expect(closed.length).toBeGreaterThan(before);
  // an Upgrade header without a handshake is no upgrade
  const plain = await get('x/ws', { headers: { upgrade: 'websocket' } });
  expect(plain.status).toBe(404);
});

test("the new element's socket and POST are the server's own, never relayed to the upstream", async () => {
  const frames: string[] = [];
  const socket = new WebSocket(`${base.replace('http', 'ws')}__hud/link?page=/docs/`);
  const state = next(socket);
  socket.addEventListener('message', ({ data }) => {
    frames.push(String(data));
  });
  expect(await state).toBe('[]');
  // answered, and what it changed arrived as the socket's next frame
  const write = async (body: object): Promise<number> => {
    const frame = next(socket);
    const { status } = await get('__hud/link', { body: JSON.stringify(body), method: 'POST' });
    await frame;
    return status;
  };
  const id = crypto.randomUUID();
  const context = { label: 'docs', selector: 'p', tag: 'p' };
  expect([
    await write({ action: 'open', context, id, page: '/docs/', text: 'hi' }),
    await write({ action: 'delete', id, page: '/docs/' }),
  ]).toEqual([204, 204]);
  expect(frames.map((frame) => frame.startsWith('['))).toEqual([true, false, true]);
  expect(seen.filter((line) => line.includes('__hud'))).toEqual([]);
  socket.close();
});
