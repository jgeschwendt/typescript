import { type Event, type Life, born, step } from '@jlg/hud-link/thread';
import type { Message, Thread } from './mount.js';
import type { Detail, Name, WatchLine } from './protocol.js';

// a thread as the store holds it: the thread machine's own fields, never the old wire's `state`
type Stored = Omit<Thread, 'read' | 'state' | 'status' | 'turn'> &
  Omit<Life, 'status'> & { context?: string; status: Thread['status'] };
// a thread from before the machine's fields: an old store's, one a page made with a `state` alone, or one stored with
// the two receipts (`seen` the user's) the one `read` replaced
type Old = Omit<Thread, 'state'> & { context?: string; seen?: boolean; state?: string };
type Author = Message['author'];
// the line a move leaves on the watch channel ('' for none), or false when the thread refuses it
type Effect = (thread: Stored, detail: Partial<Detail>, author: Author) => WatchLine | '' | false;
// what happens to a thread: who moves it, by which machine event, and the name of its effect
type Move = { author: Author; detail?: Partial<Detail>; event: Event; name: string };
// `gone`: the machine deleted the thread, which the caller takes out of its list
type Outcome = { error?: string; gone?: boolean; lines: WatchLine[]; receipts: Stored[] };

// the owner's frames as the machine's events: a first comment, a reply and an edit are all the user's word
const kinds: Record<Name, Event> = {
  anchor: 'user.move',
  delete: 'user.delete',
  edit: 'user.write',
  open: 'user.write',
  read: 'user.read',
  reopen: 'user.open',
  reply: 'user.write',
  resolve: 'user.resolve',
};

const queued = 'open.waiting.queued';

/**
The old wire's `state` of a thread, for the consumers that still read one (the old client, the show daemon), derived from the machine's fields: whose turn and its receipt, and `open.status` while a status stands over a read receipt (an unread one shows through, the old state having no way to say both). Deleted with the old wire.
*/
const stateOf = ({
  activity,
  read,
  status,
  turn,
}: Pick<Stored, 'activity' | 'read' | 'status' | 'turn'>): string => {
  if (status === 'resolved') {
    return 'resolved';
  }
  const [group, unread] = turn === 'agent' ? ['waiting', 'queued'] : ['yours', 'unread'];
  if (read) {
    return activity === undefined ? `open.${group}.read` : 'open.status';
  }
  return `open.${group}.${unread}`;
};

/**
A thread as the old wire carries it: the stored thread and its derived `state`.
*/
const wire = (thread: Stored): Thread => ({ ...thread, state: stateOf(thread) });

// what each old state meant, in the machine's fields
const lives: Record<string, Pick<Life, 'read' | 'turn'>> = {
  'open.waiting.read': { read: true, turn: 'agent' },
  'open.yours.read': { read: true, turn: 'user' },
  'open.yours.unread': { read: false, turn: 'user' },
  [queued]: { read: false, turn: 'agent' },
};
// a thread whose status had erased the turn, or stored before it carried a state, takes one from its last author
const working = { agent: 'open.yours.unread', user: 'open.waiting.read' };
const stateless = { agent: 'open.yours.read', user: queued };

/**
A thread from before the machine's fields, in them; one that has them is left as it is, but for a stored `seen`, the user's receipt of two, which is dropped: on the user's turn it becomes `read`, the one receipt (whoever's turn it is has read the other's latest), and on the agent's `read` stands. Its old `state` names the turn and the receipt; `open.status` (once `open.working`) had erased the turn, so that thread takes it from its last message's author, here and nowhere else, its status kept: after the agent's word it waits on the user, unread, after the user's on the agent, read. One stored before it carried a state is resolved, waiting on the user (the agent spoke last) or on the agent, unread.
*/
const migrate = ({ seen, state, ...thread }: Old): Stored => {
  const { activity, messages, read, turn } = thread;
  if (read !== undefined && turn !== undefined) {
    return { ...thread, read: turn === 'user' ? (seen ?? read) : read, turn };
  }
  const last = messages.at(-1)?.author ?? 'user';
  const isWorking = state === 'open.status' || state === 'open.working';
  const old = isWorking ? working[last] : (state ?? stateless[last]);
  return {
    ...thread,
    activity: isWorking && thread.status === 'open' ? (activity ?? 'on it') : undefined,
    ...born,
    ...lives[old],
    status: thread.status,
  };
};

const flat = (text = ''): string => text.replaceAll(/[\n\r]+/gu, ' ');
// a watch line names a thread by this many characters of its id
const shortId = 8;
const short = ({ id }: Stored): string => id.slice(0, shortId);
const said = (thread: Stored, message: Message): WatchLine =>
  message === thread.messages[0]
    ? `comment ${short(thread)} ${thread.page} ${flat(thread.context)} | ${flat(message.text)}`
    : `reply ${short(thread)} ${thread.page} | ${flat(message.text)}`;
const flipped = (thread: Stored): WatchLine => `status ${short(thread)} ${thread.status}`;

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
  anchor: (thread, { context, height, inspect, selector, width, x, y }) => {
    Object.assign(thread, { context, height, inspect, selector, width, x, y });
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
// the agent's read of a thread, as a watcher's delivery makes it
const reading: Move = { author: 'agent', event: 'agent.read', name: 'read' };

/**
Move `thread` through the thread machine and leave its effect's words in it; returns the watch lines, or the refusal, in the old wire's words. A delete is `gone` for the caller to take out of its list. A line that leaves the thread waiting on the agent, unread (the user's word, or a resolved thread opened again) makes it a receipt: read once a watcher is sent the line.
*/
const apply = (thread: Stored, { author, detail = {}, event, name }: Move): Outcome => {
  const next = step(thread, { text: detail.text, type: event });
  if ('refused' in next) {
    return refused(`${event} not taken in ${stateOf(thread)}`);
  }
  const words = (effects[name] ?? quiet)(thread, detail, author);
  if (words === false) {
    return refused(`${name} refused`);
  }
  const { status, ...life } = next;
  if (status === 'deleted') {
    return { gone: true, lines: [`deleted ${short(thread)}`], receipts: [] };
  }
  const isFlipped = status !== thread.status;
  Object.assign(thread, life, { status });
  const lines = [words, isFlipped ? flipped(thread) : ('' as const)].filter((line) => line !== '');
  return { lines, receipts: lines.length > 0 && stateOf(thread) === queued ? [thread] : [] };
};

/**
A new thread from an `open` frame, as the machine starts one; `more` is what the caller keeps beside it, a screenshot.
*/
const birth = (
  { context, height, inspect, page, selector, width, x, y }: Detail,
  id: string,
  more: Pick<Stored, 'shot'> = {},
): Stored => ({
  context,
  height,
  id,
  inspect,
  messages: [],
  page,
  selector,
  ...more,
  ...born,
  status: 'open',
  width,
  x,
  y,
});

export {
  type Move,
  type Old,
  type Outcome,
  type Stored,
  apply,
  birth,
  flipped,
  kinds,
  migrate,
  queued,
  reading,
  refused,
  said,
  stateOf,
  wire,
};
