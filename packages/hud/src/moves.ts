import { type SnapshotFrom, initialTransition, transition } from 'xstate';
import { type ThreadEvent, dotted, thread as machine, nest } from './machines.js';
import type { Message, Thread } from './mount.js';

type Stored = Thread & { context?: string };
type Name = 'anchor' | 'delete' | 'edit' | 'open' | 'read' | 'reopen' | 'reply' | 'resolve';
type Detail = Omit<Stored, 'messages' | 'state' | 'status'> & {
  index?: number;
  name: Name;
  text: string;
};
type Author = Message['author'];
// the words a move leaves in the thread, or false when the thread refuses it
type Effect = (thread: Stored, detail: Partial<Detail>, author: Author) => string | false;
// what happens to a thread: who moves it, by which machine events, and the name of its effect
type Move = { author: Author; detail?: Partial<Detail>; events: ThreadEvent[]; name: string };
type Snapshot = SnapshotFrom<typeof machine>;
// `gone`: the machine deleted the thread, which the caller takes out of its list
type Outcome = { error?: string; gone?: boolean; lines: string[]; receipts: Stored[] };

const kinds = {
  delete: 'delete',
  edit: 'user.edit',
  open: 'user.reply',
  read: 'user.read',
  reopen: 'reopen',
  reply: 'user.reply',
  resolve: 'user.resolve',
} as const;

const flat = (text = ''): string => text.replaceAll(/[\n\r]+/gu, ' ');
// a watch line names a thread by this many characters of its id
const shortId = 8;
const short = ({ id }: Stored): string => id.slice(0, shortId);
const said = (thread: Stored, message: Message): string =>
  `${message === thread.messages[0] ? `comment ${short(thread)} ${thread.page} ${flat(thread.context)}` : `reply ${short(thread)} ${thread.page}`} | ${flat(message.text)}`;

const now = (): string => {
  const date = new Date();
  return date.toISOString();
};
const quiet: Effect = () => '';
const reply: Effect = (thread, { text = '' }, author) => {
  const message = { at: now(), author, text };
  thread.messages.push(message);
  return author === 'user' ? said(thread, message) : '';
};
const effects: Record<string, Effect> = {
  anchor: (thread, { context, inspect }) => {
    Object.assign(thread, { context, inspect });
    return '';
  },
  edit: (thread, { index = -1, text = '' }) => {
    const message = thread.messages[index];
    if (message?.author !== 'user') {
      return false;
    }
    Object.assign(message, { edited: now(), text });
    return said(thread, message);
  },
  open: reply,
  reply,
};
const refused = (error: string): Outcome => ({ error, lines: [], receipts: [] });
const receipt: ThreadEvent = { type: 'agent.read' };
const reading: Move = { author: 'agent', events: [receipt], name: 'read' };
const aimOf = ({
  height,
  page,
  selector,
  width,
  x,
  y,
}: Stored): Pick<Thread, 'height' | 'page' | 'selector' | 'width' | 'x' | 'y'> => ({
  height,
  page,
  selector,
  width,
  x,
  y,
});

/**
The snapshot after each of `events` in turn, or why the machine does not take one: nothing changes unless all are.
*/
const run = (snapshot: Snapshot, [event, ...rest]: ThreadEvent[]): Snapshot | string => {
  if (!event) {
    return snapshot;
  }
  return snapshot.can(event)
    ? run(transition(machine, snapshot, event)[0], rest)
    : `${event.type} not taken in ${dotted(snapshot.value)}`;
};

/**
Put `thread` in the state the machine reached; a delete is `gone` for the caller to take out of its list.
*/
const settle = (thread: Stored, next: Snapshot, words: string): Outcome => {
  const state = dotted(next.value);
  const status = state === 'resolved' ? 'resolved' : 'open';
  const flipped = status !== thread.status;
  Object.assign(thread, next.context, { state, status });
  if (state === 'deleted') {
    return { gone: true, lines: [`deleted ${short(thread)}`], receipts: [] };
  }
  return {
    lines: [words, ...(flipped ? [`status ${short(thread)} ${status}`] : [])].filter(Boolean),
    receipts: words ? [thread] : [],
  };
};

/**
Move `thread` through the thread machine and leave its effect's words in it; returns the watch lines, or the refusal.
*/
const apply = (thread: Stored, { author, detail = {}, events, name }: Move): Outcome => {
  const context = aimOf(thread);
  const value = nest(thread.state.split('.'));
  const next = run(machine.resolveState({ context, value }), events);
  if (typeof next === 'string') {
    return refused(next);
  }
  const effect = effects[name] ?? quiet;
  const words = effect(thread, detail, author);
  return words === false ? refused(`${name} refused`) : settle(thread, next, words);
};

/**
A user frame as the machine's event: a re-pin carries its aim, every other name is its own event.
*/
const eventOf = ({ height, name, selector, width, x, y }: Detail): ThreadEvent =>
  name === 'anchor'
    ? { height, selector, type: 'user.anchor', width, x, y }
    : { type: kinds[name] };

/**
A new thread from an `open` frame, born in the machine's first state; `more` is what the caller keeps beside it, a screenshot.
*/
const birth = (
  { context, height, inspect, page, selector, width, x, y }: Detail,
  id: string,
  more: Pick<Stored, 'shot'> = {},
): Stored => {
  const [{ value }] = initialTransition(machine, { page, selector, x, y });
  return {
    context,
    height,
    id,
    inspect,
    messages: [],
    page,
    selector,
    ...more,
    state: dotted(value),
    status: 'open',
    width,
    x,
    y,
  };
};

export {
  type Detail,
  type Move,
  type Name,
  type Outcome,
  type Stored,
  apply,
  birth,
  eventOf,
  refused,
  receipt,
  reading,
  said,
};
