import { afterAll, expect, spyOn, test } from 'bun:test';

const { mkdirSync, mkdtempSync } = process.getBuiltinModule('node:fs');
const { tmpdir } = process.getBuiltinModule('node:os');

const directory = mkdtempSync(`${tmpdir()}/hud-upstream-`);
const seen: string[] = [];
const closed: string[] = [];
const origin = Bun.serve({
  fetch: (request, bun) => {
    const { pathname, search } = new URL(request.url);
    if (request.headers.get('upgrade') === 'websocket') {
      seen.push(`WS ${pathname}${search}`);
      bun.upgrade(request);
      return new Response();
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
    '<html><body><p>docs</p><hud-link server></hud-link><script type="module" src="/__hud/client.js"></script></body></html>',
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

const connect = async (path: string): Promise<WebSocket> => {
  const socket = new WebSocket(`${base.replace('http', 'ws')}${path}`);
  socket.binaryType = 'arraybuffer';
  await new Promise((done) => {
    socket.addEventListener('open', done);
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
