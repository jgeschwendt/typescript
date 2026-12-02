import { expect, test } from 'bun:test';
import { type AnyStateNode, type StateValue, createActor } from 'xstate';
import { type ThreadEvent, draft, layer, socket, thread } from './machines.js';

type Figure = {
  edges: { event: string; from: string; to: string }[];
  initial?: string;
  nodes: { id: string; initial?: string }[];
  parallel?: string[];
};

const EMPTY: Figure = { edges: [], nodes: [] };
const isFigure = (value: unknown): value is Figure =>
  typeof value === 'object' && value !== null && 'edges' in value && 'nodes' in value;
const drawn = async (name: string): Promise<Figure> => {
  const raw: unknown = await Bun.file(`${import.meta.dir}/../../../docs/data/${name}.json`).json();
  // the find narrows the file's JSON; a mismatch leaves EMPTY, which the test then fails on
  return [raw].find((value) => isFigure(value)) ?? EMPTY;
};

const local = ({ id }: AnyStateNode): string => id.replace(/^(?:layer|thread)\.?/u, '');
const first = ({ initial }: AnyStateNode): string =>
  initial.target.map((to) => local(to)).join(',');
const below = (node: AnyStateNode): AnyStateNode[] =>
  Object.values(node.states).flatMap((child) => [child, below(child)].flat());
const sorted = (items: string[]): string[] =>
  items.toSorted((left, right) => left.localeCompare(right));
/**
A dotted state id as the snapshot value it names: `open.waiting.queued` is `{ open: { waiting: 'queued' } }`.
*/
const nest = (path: string): StateValue => {
  const [head = '', ...rest] = path.split('.');
  return rest.length === 0 ? head : { [head]: nest(rest.join('.')) };
};

test.each([
  ['layer', layer],
  ['thread', thread],
] as const)(
  'the docs figure draws every state and transition of the %s machine',
  async (name, machine) => {
    const figure = await drawn(`hud-${name}`);
    const { root } = machine;
    const states = below(root);
    expect(sorted(figure.parallel ?? [])).toEqual(
      sorted(root.type === 'parallel' ? Object.keys(root.states) : []),
    );
    expect(sorted(figure.nodes.map(({ id }) => id))).toEqual(
      sorted(states.map((state) => local(state))),
    );
    expect(sorted(figure.edges.map(({ event, from, to }) => `${from} ${event} ${to}`))).toEqual(
      sorted(
        states.flatMap((node) =>
          Object.entries(node.on).flatMap(([event, transitions]) =>
            transitions.flatMap(({ target = [] }) =>
              target.map((to) => `${local(node)} ${event} ${local(to)}`),
            ),
          ),
        ),
      ),
    );
    expect(figure.initial ?? '').toBe(first(root));
    expect(
      sorted(
        figure.nodes
          .filter((node) => node.initial !== undefined)
          .map(({ id, initial = '' }) => `${id} ${initial}`),
      ),
    ).toEqual(
      sorted(
        states
          .filter((node) => node.initial.target.length > 0)
          .map((node) => `${local(node)} ${first(node)}`),
      ),
    );
  },
);

const pinned = { page: '/docs/hud.html', selector: 'h1', x: 50, y: 50 };
/**
A thread added at `pinned`, then `moves` in turn: where it is and whether it is over.
*/
const played = (
  ...moves: Exclude<ThreadEvent['type'], 'user.anchor'>[]
): { status: string; value: StateValue } => {
  const actor = createActor(thread, { input: pinned }).start();
  for (const type of moves) {
    actor.send(type === 'agent.status' ? { text: '', type } : { type });
  }
  return actor.getSnapshot();
};

test('the owner adds a thread by pinning a comment to a page; a drag re-pins it, the turn unchanged', () => {
  const actor = createActor(thread, { input: pinned }).start();
  expect(actor.getSnapshot()).toMatchObject({
    context: pinned,
    value: nest('open.waiting.queued'),
  });
  actor.send({ selector: 'footer a', type: 'user.anchor', x: 10, y: 90 });
  expect(actor.getSnapshot()).toMatchObject({
    context: { ...pinned, selector: 'footer a', x: 10, y: 90 },
    value: nest('open.waiting.queued'),
  });
});

test("the owner's comment is queued until the agent reads it, and queued again on the next", () => {
  expect(played('agent.read').value).toEqual(nest('open.waiting.read'));
  expect(played('agent.read', 'user.reply').value).toEqual(nest('open.waiting.queued'));
});

test('a queued comment leaves the agent one move: reading it', () => {
  expect(played('agent.status', 'agent.reply', 'agent.resolve').value).toEqual(
    nest('open.waiting.queued'),
  );
  expect(played('user.resolve').value).toBe('resolved');
});

test("the agent's status is trimmed, blank means on it, the latest wins, the owner speaking keeps it, and any exit clears it", () => {
  const actor = createActor(thread, { input: pinned }).start();
  actor.send({ type: 'agent.read' });
  actor.send({ text: '', type: 'agent.status' });
  expect(actor.getSnapshot().context).toHaveProperty('activity', 'on it');
  actor.send({ text: ' planning ', type: 'agent.status' });
  expect(actor.getSnapshot()).toMatchObject({
    context: { activity: 'planning' },
    value: nest('open.status'),
  });
  actor.send({ text: '  ', type: 'agent.status' });
  expect(actor.getSnapshot().context).toHaveProperty('activity', 'on it');
  actor.send({ text: 'thinking', type: 'agent.status' });
  actor.send({ type: 'agent.reply' });
  expect(actor.getSnapshot().context.activity).toBeUndefined();
  actor.send({ text: 'again', type: 'agent.status' });
  actor.send({ type: 'user.reply' });
  actor.send({ type: 'user.edit' });
  expect(actor.getSnapshot()).toMatchObject({
    context: { activity: 'again' },
    value: nest('open.status'),
  });
  actor.send({ text: 'last', type: 'agent.status' });
  actor.send({ type: 'agent.resolve' });
  expect(actor.getSnapshot().context.activity).toBeUndefined();
});

test("the agent's answer is unread until the owner reads it, and an edit queues like a new comment", () => {
  expect(played('agent.read', 'agent.reply').value).toEqual(nest('open.yours.unread'));
  expect(played('agent.read', 'agent.reply', 'user.read').value).toEqual(nest('open.yours.read'));
  expect(played('agent.read', 'agent.reply', 'user.edit').value).toEqual(
    nest('open.waiting.queued'),
  );
});

test('a resolved thread reopens on the owner speaking, queued for the agent', () => {
  const resolved = ['agent.read', 'agent.status', 'agent.reply', 'agent.resolve'] as const;
  expect(played(...resolved, 'user.reply').value).toEqual(nest('open.waiting.queued'));
  expect(played(...resolved, 'reopen').value).toEqual(nest('open.yours.unread'));
  expect(played(...resolved, 'delete').status).toBe('done');
});

const box = { height: 40, selector: 'figure', width: 30, x: 10, y: 20 };

test('picking, a click pins a point and a drag a box; then a pin drags while the panel opens beside', () => {
  const actor = createActor(layer).start();
  for (const type of ['pick', 'press'] as const) {
    actor.send({ type });
  }
  actor.send({ aim: pinned, type: 'release' });
  expect(actor.getSnapshot()).toMatchObject({
    context: { aim: pinned },
    value: { pointer: 'composing' },
  });
  for (const type of ['pick', 'press', 'move'] as const) {
    actor.send({ type });
  }
  expect(actor.getSnapshot().value).toMatchObject({ pointer: 'boxing' });
  actor.send({ aim: box, type: 'release' });
  expect(actor.getSnapshot()).toMatchObject({
    context: { aim: box },
    value: { pointer: 'composing' },
  });
  actor.send({ id: 'one', type: 'select' });
  for (const type of ['send', 'press', 'move'] as const) {
    actor.send({ type });
  }
  actor.send({ id: 'two', type: 'select' });
  expect(actor.getSnapshot()).toMatchObject({
    context: { selected: 'two' },
    value: { panel: 'open', pointer: 'dragging' },
  });
  actor.send({ type: 'close' });
  expect(actor.getSnapshot()).toMatchObject({ context: {}, value: { panel: 'closed' } });
});

test('a draft survives a reload as it was, and a failed send keeps the words', () => {
  const before = createActor(draft).start();
  before.send({ type: 'type' });
  const after = createActor(draft, { snapshot: before.getPersistedSnapshot() }).start();
  expect(after.getSnapshot().value).toBe('drafting');
  for (const type of ['send', 'fail']) {
    after.send({ type });
  }
  expect(after.getSnapshot().value).toBe('failed');
  for (const type of ['send', 'ack']) {
    after.send({ type });
  }
  expect(after.getSnapshot().value).toBe('empty');
});

test("a reload restores the tab's panel and thread as they were, all but a drag", () => {
  const before = createActor(layer).start();
  before.send({ id: 'one', type: 'select' });
  for (const type of ['press', 'move'] as const) {
    before.send({ type });
  }
  const after = createActor(layer, { snapshot: before.getPersistedSnapshot() }).start();
  after.send({ type: 'restore' });
  expect(after.getSnapshot()).toMatchObject({
    context: { selected: 'one' },
    value: { panel: 'open', pointer: 'idle' },
  });
  for (const type of ['pick', 'press', 'move'] as const) {
    after.send({ type });
  }
  const boxing = createActor(layer, { snapshot: after.getPersistedSnapshot() }).start();
  boxing.send({ type: 'restore' });
  expect(boxing.getSnapshot().value).toMatchObject({ panel: 'open', pointer: 'picking' });
  boxing.send({ type: 'press' });
  boxing.send({ aim: box, type: 'release' });
  const again = createActor(layer, { snapshot: boxing.getPersistedSnapshot() }).start();
  again.send({ type: 'restore' });
  expect(again.getSnapshot()).toMatchObject({
    context: { aim: box },
    value: { panel: 'open', pointer: 'composing' },
  });
});

test('the filter starts closed, on this page, resolved hidden; choosing keeps the menu open', () => {
  const actor = createActor(layer).start();
  const filter = (): StateValue => actor.getSnapshot().value;
  expect(filter()).toMatchObject({ menu: 'closed', resolved: 'hidden', scope: 'page' });
  for (const type of ['menu.toggle', 'scope.all', 'resolved.toggle'] as const) {
    actor.send({ type });
  }
  expect(filter()).toMatchObject({ menu: 'open', resolved: 'shown', scope: 'all' });
  for (const type of ['scope.page', 'resolved.toggle'] as const) {
    actor.send({ type });
  }
  expect(filter()).toMatchObject({ menu: 'open', resolved: 'hidden', scope: 'page' });
  for (const type of ['menu.toggle', 'menu.toggle', 'menu.close'] as const) {
    actor.send({ type });
  }
  expect(filter()).toMatchObject({ menu: 'closed' });
});

test('a reload restores the filter, the menu closed; closing the panel or a deselect', () => {
  const before = createActor(layer).start();
  for (const type of ['menu.toggle', 'scope.all', 'resolved.toggle'] as const) {
    before.send({ type });
  }
  before.send({ id: 'one', type: 'select' });
  const after = createActor(layer, { snapshot: before.getPersistedSnapshot() }).start();
  expect(after.getSnapshot().value).toMatchObject({ menu: 'open' });
  after.send({ type: 'restore' });
  expect(after.getSnapshot()).toMatchObject({
    context: { selected: 'one' },
    value: { menu: 'closed', panel: 'open', resolved: 'shown', scope: 'all' },
  });
  after.send({ type: 'deselect' });
  expect(after.getSnapshot()).toMatchObject({ context: {}, value: { panel: 'open' } });
  after.send({ type: 'menu.toggle' });
  after.send({ type: 'close' });
  expect(after.getSnapshot().value).toMatchObject({ menu: 'closed', panel: 'closed' });
});

test("a message's actions menu opens alone, moves between messages and shuts on every way out", () => {
  const actor = createActor(layer).start();
  const state = (): StateValue => actor.getSnapshot().value;
  const toggle = (index: number): void => {
    actor.send({ index, type: 'actions.toggle' });
  };
  expect(state()).toMatchObject({ actions: 'closed' });
  toggle(0);
  toggle(2);
  expect(state()).toMatchObject({ actions: 'open' });
  expect(actor.getSnapshot().context.menuFor).toBe(2);
  toggle(2);
  expect(state()).toMatchObject({ actions: 'closed' });
  // one menu at a time: each opening shuts the other
  toggle(1);
  actor.send({ type: 'menu.toggle' });
  expect(state()).toMatchObject({ actions: 'closed', menu: 'open' });
  toggle(1);
  expect(state()).toMatchObject({ actions: 'open', menu: 'closed' });
  actor.send({ type: 'menu.toggle' });
  expect(state()).toMatchObject({ actions: 'closed', menu: 'open' });
  actor.send({ type: 'menu.close' });
  for (const type of ['actions.close', 'close', 'deselect', 'restore'] as const) {
    toggle(0);
    actor.send({ type });
    expect(state()).toMatchObject({ actions: 'closed' });
  }
  toggle(0);
  actor.send({ id: 'one', type: 'select' });
  expect(state()).toMatchObject({ actions: 'closed' });
});

test('the panel pops out and docks; a thread chosen or dropped there keeps it out; a reload docks it', () => {
  const actor = createActor(layer).start();
  const panel = (): StateValue => (actor.getSnapshot().value as { panel: StateValue }).panel;
  actor.send({ type: 'pop' });
  expect(panel()).toBe('closed');
  actor.send({ id: 'one', type: 'select' });
  actor.send({ type: 'pop' });
  actor.send({ id: 'two', type: 'select' });
  expect([panel(), actor.getSnapshot().context.selected]).toEqual(['pip', 'two']);
  actor.send({ type: 'deselect' });
  expect([panel(), actor.getSnapshot().context.selected]).toEqual(['pip', undefined]);
  actor.send({ type: 'dock' });
  expect(panel()).toBe('open');
  actor.send({ type: 'pop' });
  const after = createActor(layer, { snapshot: actor.getPersistedSnapshot() }).start();
  after.send({ type: 'restore' });
  expect(after.getSnapshot().value).toMatchObject({ panel: 'parked' });
  // parked: a restore keeps it, a chosen or dropped thread keeps it, a pop floats it, a dock or close leaves it
  after.send({ type: 'restore' });
  after.send({ id: 'three', type: 'select' });
  expect(after.getSnapshot().value).toMatchObject({ panel: 'parked' });
  expect(after.getSnapshot().context.selected).toBe('three');
  after.send({ type: 'deselect' });
  expect(after.getSnapshot().context.selected).toBeUndefined();
  after.send({ type: 'pop' });
  expect(after.getSnapshot().value).toMatchObject({ panel: 'pip' });
  after.send({ type: 'restore' });
  after.send({ type: 'dock' });
  expect(after.getSnapshot().value).toMatchObject({ panel: 'open' });
  after.send({ type: 'pop' });
  after.send({ type: 'restore' });
  after.send({ type: 'close' });
  expect(after.getSnapshot().value).toMatchObject({ panel: 'closed' });
  actor.send({ type: 'close' });
  expect(panel()).toBe('closed');
});

test('the link is static until a server is named; the toggle swaps server and local; a served page keeps a local choice, an unserved one is static again', () => {
  const actor = createActor(layer).start();
  const link = (): StateValue => (actor.getSnapshot().value as { link: StateValue }).link;
  actor.send({ type: 'link.toggle' });
  expect(link()).toBe('static');
  actor.send({ type: 'link.server' });
  actor.send({ type: 'link.toggle' });
  expect(link()).toBe('local');
  const served = createActor(layer, { snapshot: actor.getPersistedSnapshot() }).start();
  served.send({ type: 'link.server' });
  expect(served.getSnapshot().value).toMatchObject({ link: 'local' });
  served.send({ type: 'link.toggle' });
  expect(served.getSnapshot().value).toMatchObject({ link: 'server' });
  served.send({ type: 'link.static' });
  expect(served.getSnapshot().value).toMatchObject({ link: 'static' });
  actor.send({ type: 'link.static' });
  expect(link()).toBe('static');
});

test('the socket backs off a second before reconnecting', () => {
  const actor = createActor(socket).start();
  actor.send({ type: 'open' });
  actor.send({ type: 'close' });
  expect(actor.getSnapshot().value).toBe('backoff');
});
