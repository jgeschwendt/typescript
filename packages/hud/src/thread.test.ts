import { expect, test } from 'bun:test';
import { born, stateOf, step, turns, works } from './thread.js';

type Life = typeof born;
type Event = Parameters<typeof step>[1]['type'];

/**
A thread from its start through `events`, each one taken.
*/
const played = (...events: Event[]): Life => {
  let life = born;
  for (const type of events) {
    const next = step(life, { text: `after ${type}`, type });
    if ('refused' in next) {
      throw new Error(`${type} not taken in ${next.state}`);
    }
    life = next;
  }
  return life;
};
const after = (life: Life, type: Event): unknown => {
  const next = step(life, { type });
  return 'refused' in next ? `refused in ${next.state}` : stateOf(next);
};
const answered = played('agent.read', 'agent.reply');
const resolved = played('user.resolve');
const everyEvent: Event[] = [
  'agent.delete',
  'agent.move',
  'agent.open',
  'agent.read',
  'agent.reply',
  'agent.resolve',
  'agent.status',
  'user.delete',
  'user.move',
  'user.open',
  'user.read',
  'user.resolve',
  'user.write',
];

test('a thread opens waiting on the agent, unread, with no work in flight', () => {
  expect(born).toEqual({ read: false, status: 'open', turn: 'agent' });
  expect(stateOf(born)).toBe('waiting on agent · unread');
});

test("the agent's first move on an unread thread is its read: its reply, resolve and status are refused until then", () => {
  for (const type of ['agent.reply', 'agent.resolve', 'agent.status'] as const) {
    expect(step(born, { type })).toEqual({ refused: type, state: 'waiting on agent · unread' });
  }
  expect(after(born, 'agent.read')).toBe('waiting on agent · read');
});

test("the agent's read of a thread it has read is refused, whoever's turn it is", () => {
  expect(after(played('agent.read'), 'agent.read')).toBe('refused in waiting on agent · read');
  expect(after(answered, 'agent.read')).toBe('refused in waiting on user · unread');
  expect(after(played('agent.read', 'agent.reply', 'user.read'), 'agent.read')).toBe(
    'refused in waiting on user · read',
  );
});

test("the agent's reply hands the user the turn, unread until the user reads it, once", () => {
  expect(answered).toEqual({
    activity: undefined,
    read: false,
    status: 'open',
    turn: 'user',
  });
  const seen = played('agent.read', 'agent.reply', 'user.read');
  expect(stateOf(seen)).toBe('waiting on user · read');
  expect(after(seen, 'user.read')).toBe('refused in waiting on user · read');
  expect(after(born, 'user.read')).toBe('refused in waiting on agent · unread');
  // the agent may speak again on the user's turn: unread again
  expect(after(seen, 'agent.reply')).toBe('waiting on user · unread');
});

test('a word from the user lands waiting on the agent, unread, from anywhere, an unread agent reply read on the way', () => {
  for (const life of [
    born,
    played('agent.read'),
    answered,
    played('agent.read', 'agent.reply', 'user.read'),
    resolved,
  ]) {
    expect(step(life, { type: 'user.write' })).toMatchObject(born);
  }
});

test('either side resolves an open thread, the agent only after its read', () => {
  expect(after(born, 'user.resolve')).toBe('resolved');
  expect(after(played('agent.read'), 'agent.resolve')).toBe('resolved');
  expect(after(answered, 'agent.resolve')).toBe('resolved');
  expect(after(resolved, 'user.resolve')).toBe('refused in resolved');
  expect(after(resolved, 'agent.resolve')).toBe('refused in resolved');
});

test('opening a resolved thread lands waiting on the agent, unread, whoever opens it, never handed to the user', () => {
  const closed = played('agent.read', 'agent.reply', 'user.read', 'agent.resolve');
  for (const type of ['agent.open', 'user.open'] as const) {
    expect(step(closed, { type })).toMatchObject(born);
    expect(after(born, type)).toBe('refused in waiting on agent · unread');
  }
});

test('a status is work beside the turn: it moves no turn and no receipt, on the user’s turn included', () => {
  for (const life of [played('agent.read'), answered]) {
    const working = step(life, { text: 'checking the post', type: 'agent.status' });
    expect(working).toEqual({ ...life, activity: 'checking the post' });
  }
});

test('a status is trimmed, a blank one reads "on it", and new words replace the old', () => {
  const working = played('agent.read', 'agent.status');
  expect(working.activity).toBe('after agent.status');
  expect(step(working, { text: '  planning ', type: 'agent.status' })).toMatchObject({
    activity: 'planning',
  });
  expect(step(working, { text: '  ', type: 'agent.status' })).toMatchObject({ activity: 'on it' });
  expect(step(working, { type: 'agent.status' })).toMatchObject({ activity: 'on it' });
});

test("the agent's reply ends its status, and so does leaving open; a word from the user does not", () => {
  const working = played('agent.read', 'agent.status');
  expect(step(working, { type: 'agent.reply' })).toMatchObject({ activity: undefined });
  for (const type of ['agent.resolve', 'user.resolve', 'agent.delete', 'user.delete'] as const) {
    expect(step(working, { type })).toMatchObject({ activity: undefined });
  }
  expect(step(working, { type: 'user.write' })).toEqual({
    ...born,
    activity: 'after agent.status',
  });
  expect(step(working, { type: 'user.move' })).toEqual(working);
});

test('a move re-pins and changes nothing else: the user anywhere, the agent on an open thread', () => {
  for (const life of [born, played('agent.read'), answered, resolved]) {
    expect(step(life, { type: 'user.move' })).toEqual({ ...life, activity: undefined });
  }
  expect(after(answered, 'agent.move')).toBe('waiting on user · unread');
  expect(after(resolved, 'agent.move')).toBe('refused in resolved');
});

test('either side deletes a thread from any state, and a deleted thread takes nothing', () => {
  for (const type of ['agent.delete', 'user.delete'] as const) {
    for (const life of [born, played('agent.read'), answered, resolved]) {
      expect(after(life, type)).toBe('deleted');
    }
  }
  const deleted = played('user.delete');
  expect(deleted).toMatchObject({ status: 'deleted' });
  for (const type of everyEvent) {
    expect(step(deleted, { type })).toEqual({ refused: type, state: 'deleted' });
  }
});

test('a step is pure: the thread it was given is left as it was', () => {
  const before = { ...born };
  step(born, { type: 'agent.read' });
  expect(born).toEqual(before);
});

test('the tables are the machine: six turn states, two of work, every target a state', () => {
  expect(Object.keys(turns).toSorted((left, right) => left.localeCompare(right))).toEqual([
    'deleted',
    'resolved',
    'waiting on agent · read',
    'waiting on agent · unread',
    'waiting on user · read',
    'waiting on user · unread',
  ]);
  expect(Object.keys(works)).toEqual(['idle', 'status']);
  for (const row of Object.values(turns)) {
    for (const target of Object.values(row)) {
      expect(turns).toHaveProperty([target]);
    }
  }
});
