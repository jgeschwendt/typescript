import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { afterAll, expect, spyOn, test } from 'bun:test';

const { mkdtempSync } = process.getBuiltinModule('node:fs');
const { tmpdir } = process.getBuiltinModule('node:os');

const bunResponse = Response;
const get = fetch;
const directory = mkdtempSync(`${tmpdir()}/hud-next-shell-`);
const pages = `${directory}/site`;
const sheet = (title: string, words: string): string =>
  `<html><head><title>${title}</title><link href="/site.css" rel="stylesheet"></head><body><h1>${title}</h1><p id="lead">${words}</p></body></html>`;
await Bun.write(`${pages}/index.html`, sheet('One', 'first'));
await Bun.write(`${pages}/other.html`, sheet('Other', 'elsewhere'));
await Bun.write(`${pages}/site.css`, 'p { color: red; }');
// the writes are old news by the time the server watches: no reload frame of theirs reaches the test
await Bun.sleep(300);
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

const until = async (check: () => Promise<boolean> | boolean): Promise<void> => {
  if (await check()) {
    return;
  }
  await Bun.sleep(5);
  await until(check);
};

afterAll(async () => {
  document.body.replaceChildren();
  await server.stop(true);
  await GlobalRegistrator.unregister();
});

test('the next shell’s element frames the page it was asked for and outlives its reloads: a thread opens on the framed page, a watched change reloads the frame alone or swaps its stylesheet, and the tab and the socket follow where the frame goes', async () => {
  const response = await get(base, { headers: { 'sec-fetch-dest': 'document' } });
  const html = await response.text();
  GlobalRegistrator.register({
    settings: {
      enableIframePageLoading: true,
      handleDisabledFileLoadingAsSuccess: true,
    },
    url: base,
  });
  // the server under test answers with Bun's Response
  Object.assign(globalThis, { Response: bunResponse });
  const parser = new DOMParser();
  const parsed = parser.parseFromString(html.replace(/<script.+script>/u, ''), 'text/html');
  document.body.replaceChildren(...parsed.body.childNodes);
  const { mount } = await import('@jlg/hud-link/link');
  const element = document.querySelector('hud-link-next')!;
  const viewed = async (): Promise<unknown> =>
    new Promise((done) => {
      element.addEventListener('view', done, { once: true });
    });
  const first = viewed();
  // the shell's own element, the one the shell's script mounts
  expect(mount()).toBe(element);
  await first;
  const { view } = element;
  expect([view.frame?.src, document.title]).toEqual([base, 'One']);
  await element.open(view.document.querySelector('#lead')!, 'here');
  await until(() => element.threads.size === 1);
  expect(element.threads.values().toArray()).toMatchObject([
    { context: { selector: '#lead' }, page: '/' },
  ]);
  // a watched change: the frame's window is reloaded, the tab's never (happy-dom's frame does not survive a reload, so it is only asked)
  const [inner, whole] = [view.window.location, location].map((place) =>
    spyOn(place, 'reload').mockReturnValue(),
  );
  await Bun.write(`${pages}/index.html`, sheet('One', 'second'));
  await until(() => inner!.mock.calls.length > 0);
  expect(whole!.mock.calls.length).toBe(0);
  const stylesheet = view.document.querySelector<HTMLLinkElement>('link')!;
  await Bun.write(`${pages}/site.css`, 'p { color: blue; }');
  await until(() => stylesheet.href.includes('?hud='));
  // the frame goes elsewhere: the tab takes its title and its address, and the socket its page
  const next = viewed();
  view.frame!.src = `${base}other.html`;
  await next;
  await until(() => document.title === 'Other');
  expect([location.href, element.threads.size]).toEqual([`${base}other.html`, 0]);
  whole!.mockRestore();
});
