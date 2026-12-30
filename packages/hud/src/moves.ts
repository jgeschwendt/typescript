import type { Context } from './context.js';
import type { Message, Name, Thread, WatchLine } from './protocol.js';
import { type Event, type Life, born, stateOf, step } from './thread.js';

// a thread as the store holds it
type Stored = Thread;
// where a thread is pinned: the element's context and a point on it, `left` and `top` percent of its box (none: the
// element itself), or the box it starts, with the page's `inspect`
type Pin = Pick<Stored, 'context' | 'height' | 'inspect' | 'left' | 'top' | 'width'>;
// a thread from before the store's shape: one with an element's `selector`, `x`, `y` and context string, messages
// without ids and its screenshot as `shot`, from before the machine's fields (a `state` alone), or stored with the two
// receipts (`seen` the user's) the one `read` replaced
type Old = Omit<Stored, 'context' | 'messages' | 'read' | 'turn'> & {
  context?: Context | string;
  messages: (Omit<Message, 'id'> & { id?: string })[];
  read?: boolean;
  seen?: boolean;
  selector?: string;
  shot?: string;
  state?: string;
  turn?: Life['turn'];
  x?: number;
  y?: number;
};
type Author = Message['author'];
// what a move carries: a new pin, a message named by its place (an edit) or made under `message`, and its words
type Word = { index?: number; message?: string; pin?: Pin; text?: string };
// the message a move wrote (none: true), or false when the thread refuses it
type Effect = (thread: Stored, word: Word, author: Author) => Message | boolean;
// what happens to a thread: who moves it, by which machine event, and the name of its effect
type Move = { author: Author; detail?: Word; event: Event; name: string };
// `gone`: the machine deleted the thread, which the caller takes out of its list
type Outcome = { error?: string; gone?: boolean; lines: WatchLine[] };
// an element as a context string says it: its `tag`, its `label` and the `heading` it sits under
type Spoken = Pick<Context, 'heading' | 'label' | 'tag'>;

// `<hud-link>`'s actions as the machine's events: a first comment, a reply and an edit are all the user's word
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

const queued = 'waiting on agent · unread';
const spoken = /^(?<tag>\S+) "(?<label>.*?)"(?: · under "(?<title>.*)")?$/u;

/**
The context string of an element, `<tag> "<label>" · under "<heading>"`, as a watch line says it. One with no tag is a string `heard` could not read, kept whole as its label, and says that label again.
*/
const spell = ({ heading, label, tag }: Spoken): string =>
  tag === '' ? label : `${tag} "${label}"${heading === undefined ? '' : ` · under "${heading}"`}`;

/**
A context string read back into its parts, `spell`'s inverse: one that is not in its form (none at all included) is kept whole as the label, under no tag.
*/
const heard = (context = ''): Spoken => {
  const { label = context, tag = '', title } = spoken.exec(context)?.groups ?? {};
  return { ...(title !== undefined && { heading: title }), label, tag };
};

/**
A thread of the old shape in the store's: its `selector` and context string a context, read back as `heard` reads one, `x`, `y` its point, its `shot` its `image`, each message under an id, the opening one's the thread's and every other a new one. One already in the store's shape is left as it is.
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
  messages: messages.map((message, index): Message => ({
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
  'open.waiting.queued': { read: false, turn: 'agent' },
  'open.waiting.read': { read: true, turn: 'agent' },
  'open.yours.read': { read: true, turn: 'user' },
  'open.yours.unread': { read: false, turn: 'user' },
};
// a thread whose status had erased the turn, or stored before it carried a state, takes one from its last author
const working = { agent: 'open.yours.unread', user: 'open.waiting.read' };
const stateless = { agent: 'open.yours.read', user: 'open.waiting.queued' };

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
  // the pin's own fields replace the thread's; the user's re-pin is `moved` until the agent's next read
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
Take `thread` to the `life` the machine stepped it to; false, the thread left as it was, when that life is deleted.
*/
const survives = (thread: Stored, { status, ...life }: Life): boolean => {
  if (status === 'deleted') {
    return false;
  }
  Object.assign(thread, life, { status });
  return true;
};

/**
Move `thread` through the thread machine and leave its effect's words in it; returns the watch line, or the refusal in the machine's words. A delete is `gone` for the caller to take out of its list. A watch hears the user's news alone: a thread opened, and a word or a reopen that takes a thread the agent had read, or a resolved one, to waiting on the agent, unread. A word on a thread still waiting on the agent's read, any other move and every move of the agent's say nothing.
*/
const apply = (thread: Stored, { author, detail = {}, event, name }: Move): Outcome => {
  const next = step(thread, { text: detail.text, type: event });
  if ('refused' in next) {
    return refused(`${event} not taken in ${next.state}`);
  }
  const isNews = author === 'user' && (name === 'open' || stateOf(thread) !== queued);
  const written = (effects[name] ?? quiet)(thread, detail, author);
  if (written === false) {
    return refused(`${name} refused`);
  }
  if (!survives(thread, next)) {
    return { gone: true, lines: [] };
  }
  return noted(thread, isNews ? news(thread, written, event) : []);
};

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
  type Author,
  type Move,
  type Old,
  type Outcome,
  type Pin,
  type Stored,
  type Word,
  apply,
  birth,
  kinds,
  migrate,
  opened,
  queued,
  stale,
};
