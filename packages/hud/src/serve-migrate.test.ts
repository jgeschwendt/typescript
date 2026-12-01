import { afterAll, expect, spyOn, test } from 'bun:test';

const { mkdtempSync } = process.getBuiltinModule('node:fs');
const { tmpdir } = process.getBuiltinModule('node:os');

const directory = mkdtempSync(`${tmpdir()}/hud-migrate-`);
const message = (author: string): object => ({ at: '2026-10-22T00:00:00Z', author, text: 'x' });
const legacy = (id: string, status: string, ...authors: string[]): object => ({
  id,
  messages: authors.map((author) => message(author)),
  page: '/',
  selector: 'h1',
  status,
  x: 1,
  y: 2,
});
await Bun.write(
  `${directory}/store.json`,
  JSON.stringify([
    legacy('closed', 'resolved', 'user', 'agent'),
    legacy('answered', 'open', 'user', 'agent'),
    legacy('asked', 'open', 'agent', 'user'),
    legacy('empty', 'open'),
    { ...legacy('current', 'open', 'user'), state: 'open.working' },
    { ...legacy('kept', 'open', 'user'), state: 'open.waiting.read' },
  ]),
);
Bun.argv.splice(2, Infinity, directory, '--port', '0', '--store', `${directory}/store.json`);
spyOn(console, 'log').mockReturnValue();
// serve.js reads argv once at import: this file needs `bun test --isolate`, a module registry of its own
const { server } = await import('./serve.js');

afterAll(async () => {
  await server.stop(true);
});

test('a thread stored before it carried a state takes one from its status and last message', async () => {
  const response = await fetch(`${server.url.href}__hud/threads`);
  const parse: (text: string) => { id: string; state: string }[] = JSON.parse;
  const threads = parse(await response.text());
  expect(threads.map(({ id, state }) => [id, state])).toEqual([
    ['closed', 'resolved'],
    ['answered', 'open.yours.read'],
    ['asked', 'open.waiting.queued'],
    ['empty', 'open.waiting.queued'],
    ['current', 'open.status'],
    ['kept', 'open.waiting.read'],
  ]);
});
