import { afterAll, expect, spyOn, test } from 'bun:test';
import { type Stored, migrate, stale } from './moves.js';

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
  // the old wire's context strings: one under a heading, one in no form `heard` reads
  {
    ...legacy('spoken', 'open', 'user', 'agent', 'user'),
    context: 'img "Five "big" stations" · under "Data root"',
    height: 4,
    read: false,
    turn: 'agent',
    width: 3,
  },
  { ...legacy('unspoken', 'open', 'user'), context: 'a figure', read: false, turn: 'agent' },
]);
// a thread already in the store's shape, each message under an id
const shaped: Stored = {
  context: { label: 'Docs', selector: 'h1', tag: 'h1' },
  id: 'shaped',
  left: 3,
  messages: [{ at: '2026-10-22T00:00:00Z', author: 'user', id: 'shaped', text: 'x' }],
  page: '/',
  read: false,
  status: 'open',
  top: 4,
  turn: 'agent',
};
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
type Shaped = {
  context: object;
  id: string;
  messages: { id: string }[];
};
const shapedOf: (text: string) => Shaped[] = JSON.parse;
// which of `fields` any of `threads` holds
const held = (threads: object[], fields: string[]): string[] =>
  fields.filter((field) => threads.some((thread) => Object.keys(thread).includes(field)));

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
    ['spoken', 'agent', false, undefined],
    ['unspoken', 'agent', false, undefined],
  ]);
  // the store holds the machine's fields alone: the old `state` is derived for the wire, never kept, and the one
  // receipt, never a `seen` beside it
  expect(stored.some((thread) => 'state' in thread || 'seen' in thread)).toBe(false);
});

test("an old store's threads take the new element's shape: the selector and context string a context, x and y a point, each message an id, the opening one's the thread's", async () => {
  type Wired = { context?: string; id: string; selector: string; x: number; y: number };
  const stored = shapedOf(await Bun.file(path).text());
  const [closed, spoken, unspoken] = ['closed', 'spoken', 'unspoken'].map((id) =>
    stored.find((thread) => thread.id === id)!,
  );
  expect(spoken).toMatchObject({
    context: {
      heading: 'Data root',
      label: 'Five "big" stations',
      selector: 'h1',
      tag: 'img',
    },
    height: 4,
    left: 1,
    top: 2,
    width: 3,
  });
  // a string in no form anchor.ts reads, or none, is kept whole as the label, under no tag
  expect([unspoken!.context, closed!.context]).toEqual([
    { label: 'a figure', selector: 'h1', tag: '' },
    { label: '', selector: 'h1', tag: '' },
  ]);
  expect(held(stored, ['selector', 'x', 'y'])).toEqual([]);
  const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/u;
  const made = spoken!.messages.map(({ id }) => id);
  expect([made[0], uuid.test(made[1]!), uuid.test(made[2]!), made[1] === made[2]]).toEqual([
    'spoken',
    true,
    true,
    false,
  ]);
  expect(stored.every(({ messages }) => messages.every(({ id }) => typeof id === 'string'))).toBe(
    true,
  );
  // the old wire says each as it always did: the string again, none where there was none
  const response = await fetch(`${server.url.href}__hud/threads`);
  const wired: (text: string) => Wired[] = JSON.parse;
  const served = wired(await response.text());
  expect(
    served
      .filter(({ id }) => ['closed', 'spoken', 'unspoken'].includes(id))
      .map(({ context, selector, x, y }) => [context, selector, x, y]),
  ).toEqual([
    [undefined, 'h1', 1, 2],
    ['img "Five "big" stations" · under "Data root"', 'h1', 1, 2],
    ['a figure', 'h1', 1, 2],
  ]);
});

test("a store in the new element's shape, every message under an id, is left as it is: no copy, the ids kept", async () => {
  const { id: made, ...unmade } = shaped.messages[0]!;
  expect([stale(shaped), stale({ ...shaped, messages: [unmade] }), migrate(shaped)]).toEqual([
    false,
    true,
    shaped,
  ]);
  expect(migrate({ ...shaped, messages: [unmade] }).messages[0]?.id).toBe(made);
  const fresh = `${directory}/fresh.json`;
  await Bun.write(fresh, JSON.stringify([shaped]));
  const second = Bun.spawn(
    ['bun', `${import.meta.dir}/serve.ts`, directory, '--port', '0', '--store', fresh],
    { stdout: 'pipe' },
  );
  await second.stdout.getReader().read();
  second.kill();
  await second.exited;
  expect([await Bun.file(`${fresh}.bak`).exists(), await Bun.file(fresh).json()]).toEqual([
    false,
    [shaped],
  ]);
  // one message without an id is enough to rewrite it, the ids it has kept
  const { id, ...bare } = shaped.messages[0]!;
  await Bun.write(fresh, JSON.stringify([{ ...shaped, messages: [shaped.messages[0], bare] }]));
  const third = Bun.spawn(
    ['bun', `${import.meta.dir}/serve.ts`, directory, '--port', '0', '--store', fresh],
    { stdout: 'pipe' },
  );
  await third.stdout.getReader().read();
  third.kill();
  await third.exited;
  const [rewritten] = shapedOf(await Bun.file(fresh).text());
  expect([await Bun.file(`${fresh}.bak`).exists(), rewritten!.messages[0]!.id]).toEqual([true, id]);
  expect(rewritten).toMatchObject({ context: shaped.context, left: 3, top: 4 });
  expect(rewritten!.messages[1]!.id).toMatch(/^[\da-f-]{36}$/u);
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
  const [rewritten] = shapedOf(await Bun.file(two).text());
  const bare: unknown = { ...rewritten, messages: [] };
  expect(bare).toEqual({
    context: { label: '', selector: 'h1', tag: '' },
    id: 'two',
    left: 1,
    messages: [],
    page: '/',
    read: false,
    status: 'open',
    top: 2,
    turn: 'user',
  });
  expect(rewritten?.messages).toMatchObject([{ author: 'user', id: 'two' }, { author: 'agent' }]);
});

test('a store whose thread still keeps its screenshot as `shot` is rewritten with it as `image`, the store as it was kept beside it, and the old wire still says it as `shot`', async () => {
  const shot = `${directory}/shot.json`;
  const url = '/__hud/shot/boxed.png';
  const thread = { ...shaped, id: 'boxed', messages: [{ ...shaped.messages[0]!, id: 'boxed' }] };
  expect([stale({ ...thread, shot: url }), migrate({ ...thread, shot: url })]).toEqual([
    true,
    { ...thread, image: url },
  ]);
  await Bun.write(shot, JSON.stringify([{ ...thread, shot: url }]));
  const second = Bun.spawn(
    ['bun', `${import.meta.dir}/serve.ts`, directory, '--port', '0', '--store', shot],
    { stdout: 'pipe' },
  );
  const { value } = await second.stdout.getReader().read();
  const decoder = new TextDecoder();
  const [served] = /http:\/\/\S+\//u.exec(decoder.decode(value))!;
  const response = await fetch(`${served}__hud/threads`);
  const wired: (text: string) => { image?: string; shot?: string }[] = JSON.parse;
  const [boxed] = wired(await response.text());
  second.kill();
  await second.exited;
  expect([boxed?.shot, boxed?.image]).toEqual([url, undefined]);
  expect(await Bun.file(`${shot}.bak`).json()).toEqual([{ ...thread, shot: url }]);
  expect(await Bun.file(shot).json()).toEqual([{ ...thread, image: url }]);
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
    ['spoken', 'open.waiting.queued'],
    ['unspoken', 'open.waiting.queued'],
  ]);
});

test('a watch connects to a migrated store and is sent its backlog: each thread waiting on the agent’s read as open, the store holding no line of theirs', async () => {
  const socket = new WebSocket(`${server.url.href.replace('http', 'ws')}__hud/watch`);
  const lines: string[] = [];
  socket.addEventListener('message', ({ data }) => {
    lines.push(String(data));
  });
  await new Promise((done) => {
    socket.addEventListener('open', done);
  });
  await Bun.sleep(50);
  socket.close();
  expect(lines).toEqual([
    'status asked open',
    'status empty open',
    'status odd open',
    'status two queu open',
    'status spoken open',
    'status unspoken open',
  ]);
  // the server still answers
  const response = await fetch(`${server.url.href}__hud/threads`);
  expect(response.status).toBe(200);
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
