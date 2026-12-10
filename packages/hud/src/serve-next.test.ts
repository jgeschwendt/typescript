import { afterAll, expect, spyOn, test } from 'bun:test';

const { mkdtempSync } = process.getBuiltinModule('node:fs');
const { tmpdir } = process.getBuiltinModule('node:os');

const directory = mkdtempSync(`${tmpdir()}/hud-next-`);
const pages = `${directory}/site`;
await Bun.write(`${pages}/index.html`, '<html><body><p>plain</p></body></html>');
await Bun.write(
  `${pages}/own.html`,
  '<html><body><script data-hud src="build/link.js" type="module"></script></body></html>',
);
Bun.argv.splice(
  2,
  Infinity,
  pages,
  '--layer',
  'next',
  '--port',
  '0',
  '--store',
  `${directory}/store.json`,
);
spyOn(console, 'log').mockReturnValue();
// serve.js reads argv once at import: this file needs `bun test --isolate`
const { server } = await import('./serve.js');
const base = server.url.href;
/**
The page at `path` as a client that loads it as `destination` gets it, by `method`: a tab's navigation, a frame's, or one that does not say.
*/
const load = async (path: string, destination?: string, method = 'GET'): Promise<string> => {
  const headers = destination === undefined ? undefined : { 'sec-fetch-dest': destination };
  const response = await fetch(`${base}${path}`, { headers, method });
  return response.text();
};
const element = '<script data-server="/__hud/link" src="/__hud/next.js" type="module"></script>';

afterAll(async () => {
  await server.stop(true);
});

test('with --layer next a tab navigating to a page gets the next shell: <hud-link-next> on the door, marked `shell`, and its script, never the page, the old layer or a reload script', async () => {
  const html = await load('', 'document');
  expect(html).toContain('<hud-link-next server="/__hud/link" shell></hud-link-next>');
  expect(html).toContain(element);
  for (const part of [
    '<p>plain</p>',
    '/__hud/client.js',
    '<hud-link ',
    "new URL('/__hud/reload'",
  ]) {
    expect(html).not.toContain(part);
  }
});

test('with --layer next the shell’s frame gets the page alone: no hud element, no hud script, its reload driven from the shell; a page that loads hud itself loses its script there', async () => {
  const html = await load('', 'iframe');
  expect(html).toBe('<html><body><p>plain</p></body></html>');
  expect(await load('own.html', 'iframe')).toBe('<html><body></body></html>');
});

test('with --layer next a client that does not say what it loads, or a form posted from the tab, gets the page with <hud-link-next>’s script and the reload socket, as before the shell', async () => {
  for (const html of [await load(''), await load('', 'document', 'POST')]) {
    expect(html).toContain('<p>plain</p>');
    expect(html).toContain(element);
    expect(html).toContain("new URL('/__hud/reload'");
  }
});

test('with --layer next a page that loads hud itself is never framed: a tab gets it with its own element and only the reload socket', async () => {
  const html = await load('own.html', 'document');
  expect(html).toContain('<script data-hud src="build/link.js" type="module"></script>');
  expect(html).not.toContain('/__hud/next.js');
  expect(html).not.toContain(' shell>');
  expect(html).toContain("new URL('/__hud/reload'");
});

test('/__hud/next.js is hud-link’s element, built for the browser', async () => {
  const response = await fetch(`${base}__hud/next.js`);
  expect(response.status).toBe(200);
  expect(await response.text()).toContain('hud-link-next');
});
