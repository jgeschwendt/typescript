import { expect, test } from 'bun:test';
import { type StateValue, createActor } from 'xstate';
import { draft, layer, socket } from './machines.js';

const pinned = { selector: 'h1', x: 50, y: 50 };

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
