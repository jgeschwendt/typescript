import type { Context } from '@jlg/hud-link/context';
import { type Event, type Life, born, step } from '@jlg/hud-link/thread';
import { heard, spell } from './anchor.js';
import type { Message, Thread } from './mount.js';
import type { Detail, Name, WatchLine } from './protocol.js';

// a message as the store holds it: under an id, the opening one's the thread's
type Kept = Message & { id: string };
// where a thread is pinned, in `<hud-link-next>`'s shape: the element's context and a point on it, `left` and `top`
// percent of its box (none: the element itself), with what the old layer keeps beside them
type Pin = Pick<Thread, 'height' | 'inspect' | 'width'> & {
  context: Context;
  left?: number;
  top?: number;
};
// a thread as the store holds it: the thread machine's own fields and the new element's shape, never the old wire's
// `state`, `selector`, `x`, `y`, context string or `shot`, which `wire` derives
type Stored = Omit<Life, 'status'> &
  Pick<Thread, 'id' | 'page' | 'status'> &
  Pin & {
    // a box thread's screenshot, the URL the server serves it at
    image?: string | undefined;
    messages: Kept[];
    // the user re-pinned it since the agent's last read, which returns and clears it
    moved?: boolean | undefined;
    // the watch line that left it waiting on the agent, unread: a watch's backlog replays it until the agent's read
    news?: WatchLine | undefined;
  };
// a thread from before the store's shape: one in the old wire's (its `selector`, `x`, `y` and context string, its
// messages without ids, its screenshot as `shot`), from before the machine's fields (a `state` alone), or stored with
// the two receipts (`seen` the user's) the one `read` replaced
type Old = Omit<Stored, 'context' | 'messages' | 'read' | 'turn'> &
  Partial<Pick<Thread, 'selector' | 'shot' | 'x' | 'y'>> & {
    context?: Context | string;
    messages: (Message & { id?: string })[];
    read?: boolean;
    seen?: boolean;
    state?: string;
    turn?: Life['turn'];
  };
type Author = Message['author'];
// what a move carries, in the store's shape: a new pin, a message named by its place (the old wire) or made under
// `message` (the new one), and its words
type Word = { index?: number; message?: string; pin?: Pin; text?: string };
// the message a move wrote (none: true), or false when the thread refuses it
type Effect = (thread: Stored, word: Word, author: Author) => Message | boolean;
// what happens to a thread: who moves it, by which machine event, and the name of its effect
type Move = { author: Author; detail?: Word; event: Event; name: string };
// `gone`: the machine deleted the thread, which the caller takes out of its list
type Outcome = { error?: string; gone?: boolean; lines: WatchLine[] };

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

// a thread pinned to no point shows on the middle of its element, in percent
const middle = 50;

/**
A thread as the old wire carries it, derived from the stored one: its `state`, its element's `selector` and context string, its point as `x` and `y`, and its `image` as `shot`.
*/
const wire = ({ context, image, left = middle, top = middle, ...thread }: Stored): Thread => ({
  ...thread,
  ...(spell(context) !== '' && { context: spell(context) }),
  ...(image !== undefined && { shot: image }),
  selector: context.selector,
  state: stateOf(thread),
  x: left,
  y: top,
});

/**
An old frame's pin in the store's shape: its `selector` and context string as the context, read back as anchor.ts reads one, and `x`, `y` as the point.
*/
const pinned = ({ context, height, inspect, selector, width, x, y }: Detail): Pin => ({
  context: { ...heard(context), selector },
  height,
  inspect,
  left: x,
  top: y,
  width,
});

/**
A thread of the old wire's shape in the store's: pinned as `pinned` pins a frame, its `shot` its `image`, each message under an id, the opening one's the thread's and every other a new one. One already in the store's shape is left as it is.
*/
const settled = ({
  context,
  messages,
  selector = '',
  shot,
  x,
  y,
  ...thread
}: Old): Omit<Old, 'context' | 'messages' | 'selector' | 'shot' | 'x' | 'y'> &
  Pick<Stored, 'context' | 'messages'> => ({
  ...thread,
  ...(shot !== undefined && { image: shot }),
  ...(typeof context === 'object'
    ? { context }
    : { context: { ...heard(context), selector }, left: x, top: y }),
  messages: messages.map((message, index): Kept => ({
    ...message,
    id: message.id ?? (index === 0 ? thread.id : crypto.randomUUID()),
  })),
});

/**
Whether a stored thread is from before the store's shape, so `migrate` rewrites it.
*/
const stale = ({ context, messages, seen, shot, turn }: Old): boolean =>
  seen !== undefined ||
  shot !== undefined ||
  turn === undefined ||
  typeof context !== 'object' ||
  messages.some(({ id }) => id === undefined);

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
A thread from before the store's shape, in it (`settled`), and from before the machine's fields, in them; one that has them is left as it is, but for a stored `seen`, the user's receipt of two, which is dropped: on the user's turn it becomes `read`, the one receipt (whoever's turn it is has read the other's latest), and on the agent's `read` stands. Its old `state` names the turn and the receipt; `open.status` (once `open.working`) had erased the turn, so that thread takes it from its last message's author, here and nowhere else, its status kept: after the agent's word it waits on the user, unread, after the user's on the agent, read. One stored before it carried a state is resolved, waiting on the user (the agent spoke last) or on the agent, unread.
*/
const migrate = ({ seen, state, ...former }: Old): Stored => {
  const thread = settled(former);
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
    ? `comment ${short(thread)} ${thread.page} ${flat(spell(thread.context))} | ${flat(message.text)}`
    : `reply ${short(thread)} ${thread.page} | ${flat(message.text)}`;
// a resolved thread the user opened again, with no new word
const opened = (thread: Stored): WatchLine => `status ${short(thread)} open`;

const now = (): string => {
  const date = new Date();
  return date.toISOString();
};
const quiet: Effect = () => true;
// a message under the id its sender made, else one made here
const reply: Effect = (thread, { message = crypto.randomUUID(), text = '' }, author) => {
  const added = { at: now(), author, id: message, text };
  thread.messages.push(added);
  return added;
};
const effects: Record<string, Effect> = {
  // the pin's own fields replace the thread's: the old wire sends every one, the new only the context and the point;
  // the user's re-pin is `moved` until the agent's next read
  anchor: (thread, { pin }) => {
    Object.assign(thread, pin, { moved: true });
    return true;
  },
  edit: (thread, { index = -1, text = '' }) => {
    const message = thread.messages[index];
    if (message?.author !== 'user') {
      return false;
    }
    Object.assign(message, { edited: now(), text });
    return message;
  },
  // the agent's re-pin, by the whole context it knows, and never `moved`
  move: (thread, { pin }) => {
    Object.assign(thread, pin);
    return true;
  },
  // the opening message has the thread's id
  open: (thread, word, author) => reply(thread, { ...word, message: thread.id }, author),
  // the agent's read finds the user's re-pin, so none is left for its next
  read: (thread, _word, author) => {
    if (author === 'agent') {
      thread.moved = undefined;
    }
    return true;
  },
  reply,
};
const refused = (error: string): Outcome => ({ error, lines: [] });

/**
The line a watch hears of the user's news: the word a move wrote, or for a resolved thread opened again with none, that it is open.
*/
const news = (thread: Stored, written: Message | true, event: Event): WatchLine[] => {
  if (written !== true) {
    return [said(thread, written)];
  }
  return event === 'user.open' ? [opened(thread)] : [];
};

/**
A move's `lines` as its outcome, the thread keeping the one that left it waiting on the agent, unread, for a watch's backlog: a later word there leaves it standing, and it goes once the thread waits there no more (the agent's read, a resolve).
*/
const noted = (thread: Stored, lines: WatchLine[]): Outcome => {
  thread.news = stateOf(thread) === queued ? (lines[0] ?? thread.news) : undefined;
  return { lines };
};

/**
Move `thread` through the thread machine and leave its effect's words in it; returns the watch line, or the refusal, in the old wire's words. A delete is `gone` for the caller to take out of its list. A watch hears the user's news alone: a thread opened, and a word or a reopen that takes a thread the agent had read, or a resolved one, to waiting on the agent, unread. A word on a thread still waiting on the agent's read, any other move and every move of the agent's say nothing.
*/
const apply = (thread: Stored, { author, detail = {}, event, name }: Move): Outcome => {
  const next = step(thread, { text: detail.text, type: event });
  if ('refused' in next) {
    return refused(`${event} not taken in ${stateOf(thread)}`);
  }
  const isNews = author === 'user' && (name === 'open' || stateOf(thread) !== queued);
  const written = (effects[name] ?? quiet)(thread, detail, author);
  if (written === false) {
    return refused(`${name} refused`);
  }
  const { status, ...life } = next;
  if (status === 'deleted') {
    return { gone: true, lines: [] };
  }
  Object.assign(thread, life, { status });
  return noted(thread, isNews ? news(thread, written, event) : []);
};

/**
The owner's old frame as its move: the user's, by the machine event of its name, its fields in the store's shape.
*/
const owner = (detail: Detail): Move => ({
  author: 'user',
  detail: { index: detail.index, pin: pinned(detail), text: detail.text },
  event: kinds[detail.name],
  name: detail.name,
});

/**
A new thread on `page` under `id`, pinned by `pin`, as the machine starts one; `more` is what the caller keeps beside it, a screenshot's `image`.
*/
const birth = (
  { context, height, id, inspect, left, page, top, width }: Pick<Stored, 'id' | 'page'> & Pin,
  more: Pick<Stored, 'image'> = {},
): Stored => ({
  context,
  height,
  id,
  inspect,
  left,
  messages: [],
  page,
  ...more,
  ...born,
  status: 'open',
  top,
  width,
});

export {
  type Move,
  type Old,
  type Outcome,
  type Pin,
  type Stored,
  apply,
  birth,
  kinds,
  migrate,
  opened,
  owner,
  pinned,
  queued,
  refused,
  stale,
  stateOf,
  wire,
};
