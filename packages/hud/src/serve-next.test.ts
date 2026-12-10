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
const navigate = async (path: string): Promise<string> => {
  const response = await fetch(`${base}${path}`, { headers: { 'sec-fetch-dest': 'document' } });
  return response.text();
};

afterAll(async () => {
  await server.stop(true);
});

test('with --layer next a tab gets the page itself, never the shell: <hud-link-next> on the door and the reload socket, no old layer', async () => {
  const html = await navigate('');
  expect(html).toContain('<p>plain</p>');
  expect(html).toContain(
    '<script data-server="/__hud/link" src="/__hud/next.js" type="module"></script>',
  );
  expect(html).toContain("new URL('/__hud/reload'");
  expect(html).not.toContain('/__hud/client.js');
  expect(html).not.toContain('<hud-link');
});

test('with --layer next a page that loads hud itself keeps its own element and gets only the reload socket', async () => {
  const html = await navigate('own.html');
  expect(html).toContain('<script data-hud src="build/link.js" type="module"></script>');
  expect(html).not.toContain('/__hud/next.js');
  expect(html).toContain("new URL('/__hud/reload'");
});

test('/__hud/next.js is hud-link’s element, built for the browser', async () => {
  const response = await fetch(`${base}__hud/next.js`);
  expect(response.status).toBe(200);
  expect(await response.text()).toContain('hud-link-next');
});
