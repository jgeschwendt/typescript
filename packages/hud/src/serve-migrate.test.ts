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
const old = JSON.stringify([
  legacy('closed', 'resolved', 'user', 'agent'),
  legacy('answered', 'open', 'user', 'agent'),
  legacy('asked', 'open', 'agent', 'user'),
  legacy('empty', 'open'),
  { ...legacy('current', 'open', 'user'), state: 'open.working' },
  { ...legacy('kept', 'open', 'user'), state: 'open.waiting.read' },
  { ...legacy('unseen', 'open', 'user', 'agent'), state: 'open.yours.unread' },
  { ...legacy('working', 'open', 'user'), activity: 'planning', state: 'open.status' },
  { ...legacy('followed', 'open', 'user', 'agent'), activity: 'checking', state: 'open.status' },
  { ...legacy('odd', 'open', 'user'), state: 'no such state' },
  // stored with two receipts, `seen` the user's: the one flag is the receipt of whoever's turn it is
  { ...legacy('two unseen', 'open', 'user', 'agent'), read: true, seen: false, turn: 'user' },
  { ...legacy('two seen', 'open', 'user', 'agent'), read: true, seen: true, turn: 'user' },
  { ...legacy('two queued', 'open', 'user'), read: false, seen: true, turn: 'agent' },
  { ...legacy('two read', 'open', 'user'), read: true, seen: true, turn: 'agent' },
  // stored with the one flag: as it is
  { ...legacy('one', 'open', 'user', 'agent'), read: false, turn: 'user' },
]);
const path = `${directory}/store.json`;
await Bun.write(path, old);
// a copy from an earlier migration is never written over
const kept = `${directory}/kept.json`;
await Bun.write(kept, old);
await Bun.write(`${kept}.bak`, 'the first copy');
Bun.argv.splice(2, Infinity, directory, '--port', '0', '--store', path);
spyOn(console, 'log').mockReturnValue();
// serve.js reads argv once at import: this file needs `bun test --isolate`, a module registry of its own
const { server } = await import('./serve.js');

type Life = {
  activity?: string;
  id: string;
  read: boolean;
  state?: string;
  turn: string;
};
const parse: (text: string) => Life[] = JSON.parse;

afterAll(async () => {
  await server.stop(true);
});

test("an old store's threads take the thread machine's fields from their state, a status-only one its turn from its last author; after the agent's word it waits on the user, unread", async () => {
  const stored = parse(await Bun.file(path).text());
  expect(stored.map(({ activity, id, read, turn }) => [id, turn, read, activity])).toEqual([
    ['closed', 'user', true, undefined],
    ['answered', 'user', true, undefined],
    ['asked', 'agent', false, undefined],
    ['empty', 'agent', false, undefined],
    ['current', 'agent', true, 'on it'],
    ['kept', 'agent', true, undefined],
    ['unseen', 'user', false, undefined],
    ['working', 'agent', true, 'planning'],
    ['followed', 'user', false, 'checking'],
    ['odd', 'agent', false, undefined],
    ['two unseen', 'user', false, undefined],
    ['two seen', 'user', true, undefined],
    ['two queued', 'agent', false, undefined],
    ['two read', 'agent', true, undefined],
    ['one', 'user', false, undefined],
  ]);
  // the store holds the machine's fields alone: the old `state` is derived for the wire, never kept, and the one
  // receipt, never a `seen` beside it
  expect(stored.some((thread) => 'state' in thread || 'seen' in thread)).toBe(false);
});

test('a store whose threads all have a turn, one still with the two receipts, is rewritten with the one', async () => {
  const two = `${directory}/two.json`;
  const thread = {
    ...legacy('two', 'open', 'user', 'agent'),
    read: true,
    seen: false,
    turn: 'user',
  };
  await Bun.write(two, JSON.stringify([thread]));
  const second = Bun.spawn(
    ['bun', `${import.meta.dir}/serve.ts`, directory, '--port', '0', '--store', two],
    { stdout: 'pipe' },
  );
  await second.stdout.getReader().read();
  second.kill();
  await second.exited;
  expect(await Bun.file(`${two}.bak`).json()).toEqual([thread]);
  expect(await Bun.file(two).json()).toEqual([{ ...thread, read: false, seen: undefined }]);
});

test('the old wire still carries a state, derived from the fields', async () => {
  const response = await fetch(`${server.url.href}__hud/threads`);
  const threads = parse(await response.text());
  expect(threads.map(({ id, state }) => [id, state])).toEqual([
    ['closed', 'resolved'],
    ['answered', 'open.yours.read'],
    ['asked', 'open.waiting.queued'],
    ['empty', 'open.waiting.queued'],
    ['current', 'open.status'],
    ['kept', 'open.waiting.read'],
    ['unseen', 'open.yours.unread'],
    ['working', 'open.status'],
    // a status over an unread receipt: the receipt shows through
    ['followed', 'open.yours.unread'],
    ['odd', 'open.waiting.queued'],
    ['two unseen', 'open.yours.unread'],
    ['two seen', 'open.yours.read'],
    ['two queued', 'open.waiting.queued'],
    ['two read', 'open.waiting.read'],
    ['one', 'open.yours.unread'],
  ]);
});

test('the store as it was is kept beside it once, before the first rewrite, and never written over', async () => {
  expect(await Bun.file(`${path}.bak`).text()).toBe(old);
  // another server on a store whose copy an earlier migration left: the store is rewritten, the copy stands
  const second = Bun.spawn(
    ['bun', `${import.meta.dir}/serve.ts`, directory, '--port', '0', '--store', kept],
    { stdout: 'pipe' },
  );
  // its printed URL: the store is loaded by then
  await second.stdout.getReader().read();
  second.kill();
  await second.exited;
  expect(await Bun.file(`${kept}.bak`).text()).toBe('the first copy');
  expect(parse(await Bun.file(kept).text())[0]).toHaveProperty('turn', 'user');
});
