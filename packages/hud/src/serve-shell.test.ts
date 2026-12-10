import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { afterAll, expect, spyOn, test } from 'bun:test';
import type { Thread } from './index.js';

const { mkdtempSync } = process.getBuiltinModule('node:fs');
const { tmpdir } = process.getBuiltinModule('node:os');

const bunResponse = Response;
const get = fetch;
const directory = mkdtempSync(`${tmpdir()}/hud-shell-`);
const pages = `${directory}/site`;
const parse: (text: string) => Thread[] = JSON.parse;
const sheet = (title: string, words: string): string =>
  `<html><head><title>${title}</title></head><body><h1>${title}</h1><p id="lead">${words}</p></body></html>`;
await Bun.write(`${pages}/index.html`, sheet('One', 'first'));
await Bun.write(`${pages}/other.html`, sheet('Other', 'elsewhere'));
// the writes are old news by the time the server watches: no reload frame of theirs reaches the test
await Bun.sleep(300);
Bun.argv.splice(
  2,
  Infinity,
  pages,
  '--layer',
  'old',
  '--port',
  '0',
  '--store',
  `${directory}/store.json`,
);
spyOn(console, 'log').mockReturnValue();
// serve.js reads argv once at import, and client.js mounts once: this file needs `bun test --isolate`
const { server } = await import('./serve.js');
const base = server.url.href;

const until = async (check: () => Promise<boolean> | boolean): Promise<void> => {
  if (await check()) {
    return;
  }
  await Bun.sleep(5);
  await until(check);
};
const statusOf = async (path: string): Promise<number> => {
  const response = await get(`${base}${path}`);
  return response.status;
};

afterAll(async () => {
  await server.stop(true);
  await GlobalRegistrator.unregister();
});

test('the shell’s client frames the page it was asked for and outlives its reloads: a watched change reloads the frame alone, and the tab follows where the frame goes', async () => {
  const response = await get(base, { headers: { 'sec-fetch-dest': 'document' } });
  const html = await response.text();
  GlobalRegistrator.register({
    settings: { enableIframePageLoading: true, handleDisabledFileLoadingAsSuccess: true },
    url: base,
  });
  // the server under test answers with Bun's Response
  Object.assign(globalThis, { Response: bunResponse });
  const parser = new DOMParser();
  const parsed = parser.parseFromString(html.replace(/<script.+script>/u, ''), 'text/html');
  document.body.replaceChildren(...parsed.body.childNodes);
  await import('./client.js');
  const host = document.querySelector('hud-link-old')!;
  const pane = document.querySelector('iframe')!;
  const shadow = host.querySelector('div')!.shadowRoot!;
  const pins = (): number => shadow.querySelectorAll('button[data-status]').length;
  // the frame is made by the client, before the layer in the shell's body, and asks for the tab's own URL
  expect([pane.src, pane.nextElementSibling, host.hasAttribute('shell')]).toEqual([
    base,
    host,
    true,
  ]);
  await until(() => document.title === 'One');
  // the page's own <hud-link-old> is the server's, and the tab said which page it is on once the frame had it
  expect(pane.contentDocument!.querySelector('hud-link-old')!.hasAttribute('server')).toBe(true);
  await until(async () => (await statusOf('__hud/inspect?selector=h1&page=/')) === 200);
  host.dispatchEvent(
    new CustomEvent('hud:open', { detail: { selector: '#lead', text: 'here', x: 5, y: 6 } }),
  );
  await until(() => pins() === 1);
  const stored = await get(`${base}__hud/threads`);
  expect(parse(await stored.text())).toMatchObject([
    { context: 'p "first" · under "One"', page: '/', selector: '#lead' },
  ]);
  // a page script's moves, on the framed page's own <hud-link-old>, are the owner's: each written once
  const port = pane.contentDocument!.querySelector('hud-link-old')!;
  const threads = async (): Promise<Thread[]> => {
    const listed = await get(`${base}__hud/threads`);
    return parse(await listed.text());
  };
  port.dispatchEvent(
    new CustomEvent('hud:open', { detail: { selector: 'h1', text: 'asked', x: 1, y: 2 } }),
  );
  await until(() => pins() === 2);
  const [, asked] = await threads();
  port.dispatchEvent(new CustomEvent('hud:reply', { detail: { id: asked!.id, text: 'said' } }));
  const words = async (): Promise<string[][]> => {
    const listed = await threads();
    return listed.map(({ messages }) => messages.map(({ text }) => text));
  };
  await until(async () => {
    const [, second] = await words();
    return second!.length > 1;
  });
  // a second send would have landed by now, the socket's frames taken in order
  await Bun.sleep(50);
  expect(await words()).toEqual([['here'], ['asked', 'said']]);
  // a watched change: the frame's window is reloaded, the tab's never (happy-dom's frame does not survive a reload, so it is only asked)
  const [inner, whole] = [pane.contentWindow!.location, location].map((place) =>
    spyOn(place, 'reload').mockReturnValue(),
  );
  await Bun.write(`${pages}/index.html`, sheet('One', 'second'));
  await until(() => inner!.mock.calls.length > 0);
  expect([
    whole!.mock.calls.length,
    document.querySelector('hud-link-old> div')!.shadowRoot,
  ]).toEqual([0, shadow]);
  // the frame goes elsewhere: the tab takes its title and its address, and tells the server its page
  pane.src = `${base}other.html`;
  await until(() => document.title === 'Other');
  expect([location.href, pins()]).toEqual([`${base}other.html`, 0]);
  await until(async () => (await statusOf('__hud/inspect?selector=h1&page=/other.html')) === 200);
  whole!.mockRestore();
});
