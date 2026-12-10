// The thread machine, by hand: two tables (state × event → next state) and one pure step. The server that holds a
// thread runs it; nothing here touches a page.

type Turn = 'agent' | 'user';

/**
A thread's life as its server stores it: `status`, whose `turn` it is, the one receipt (`read`: whoever's turn it is has read the other's latest) and `activity`, the agent's status words while its work is in flight. `deleted` is only ever a step's result: a deleted thread is not kept.
*/
type Life = {
  activity?: string | undefined;
  read: boolean;
  status: 'deleted' | 'open' | 'resolved';
  turn: Turn;
};

/**
The turn region's states, in the thread chart's words: the four inside `open`, then `resolved` and `deleted`.
*/
type State = 'deleted' | 'resolved' | `waiting on ${Turn} · ${'read' | 'unread'}`;

/**
The work region's states, beside the turn while a thread is `open`.
*/
type Work = 'idle' | 'status';

/**
What happens to a thread, named for who does it. `user.write` is any word from the user (a reply or an edit); `open` opens a resolved thread again; `move` re-pins it.
*/
type Event =
  | 'agent.delete'
  | 'agent.move'
  | 'agent.open'
  | 'agent.read'
  | 'agent.reply'
  | 'agent.resolve'
  | 'agent.status'
  | 'user.delete'
  | 'user.move'
  | 'user.open'
  | 'user.read'
  | 'user.resolve'
  | 'user.write';

/**
One event on one thread; `text` is a status's words.
*/
type Move = { text?: string | undefined; type: Event };

/**
An event the thread's state does not take: nothing changed.
*/
type Refusal = { refused: Event; state: State };

/**
The turn: every event each state takes and the state it lands in; an event a state does not list is refused there. The agent's first move on an unread thread is its read, so its reply, resolve and status are not taken until then, and a second read is not taken either. A word from the user always lands waiting on the agent, unread (over an agent reply it never read, that reply is read first), and so does opening a resolved thread, by either side. A status and a move change no turn.
*/
const turns: Record<State, Partial<Record<Event, State>>> = {
  deleted: {},
  resolved: {
    'agent.delete': 'deleted',
    'agent.open': 'waiting on agent · unread',
    'user.delete': 'deleted',
    'user.move': 'resolved',
    'user.open': 'waiting on agent · unread',
    'user.write': 'waiting on agent · unread',
  },
  'waiting on agent · read': {
    'agent.delete': 'deleted',
    'agent.move': 'waiting on agent · read',
    'agent.reply': 'waiting on user · unread',
    'agent.resolve': 'resolved',
    'agent.status': 'waiting on agent · read',
    'user.delete': 'deleted',
    'user.move': 'waiting on agent · read',
    'user.resolve': 'resolved',
    'user.write': 'waiting on agent · unread',
  },
  'waiting on agent · unread': {
    'agent.delete': 'deleted',
    'agent.move': 'waiting on agent · unread',
    'agent.read': 'waiting on agent · read',
    'user.delete': 'deleted',
    'user.move': 'waiting on agent · unread',
    'user.resolve': 'resolved',
    'user.write': 'waiting on agent · unread',
  },
  'waiting on user · read': {
    'agent.delete': 'deleted',
    'agent.move': 'waiting on user · read',
    'agent.reply': 'waiting on user · unread',
    'agent.resolve': 'resolved',
    'agent.status': 'waiting on user · read',
    'user.delete': 'deleted',
    'user.move': 'waiting on user · read',
    'user.resolve': 'resolved',
    'user.write': 'waiting on agent · unread',
  },
  'waiting on user · unread': {
    'agent.delete': 'deleted',
    'agent.move': 'waiting on user · unread',
    'agent.reply': 'waiting on user · unread',
    'agent.resolve': 'resolved',
    'agent.status': 'waiting on user · unread',
    'user.delete': 'deleted',
    'user.move': 'waiting on user · unread',
    'user.read': 'waiting on user · read',
    'user.resolve': 'resolved',
    'user.write': 'waiting on agent · unread',
  },
};

/**
The work, a region of `open` beside the turn: a status starts it or replaces its words, the agent's reply ends it, and so does leaving `open`. No other event moves it: a word from the user leaves a status standing.
*/
const works: Record<Work, Partial<Record<Event, Work>>> = {
  idle: { 'agent.status': 'status' },
  status: { 'agent.reply': 'idle', 'agent.status': 'status' },
};

/**
What each state sets in a thread's stored fields; `resolved` and `deleted` leave the turn and its receipt as they stood.
*/
const lives: Record<State, Partial<Life>> = {
  deleted: { status: 'deleted' },
  resolved: { status: 'resolved' },
  'waiting on agent · read': { read: true, status: 'open', turn: 'agent' },
  'waiting on agent · unread': { read: false, status: 'open', turn: 'agent' },
  'waiting on user · read': { read: true, status: 'open', turn: 'user' },
  'waiting on user · unread': { read: false, status: 'open', turn: 'user' },
};

/**
A thread as it opens: waiting on the agent, unread, no work in flight.
*/
const born: Life = { read: false, status: 'open', turn: 'agent' };

/**
The state a thread's stored fields name. Whose turn it is is the stored field, never read off a message's author.
*/
const stateOf = ({ read, status, turn }: Life): State =>
  status === 'open' ? `waiting on ${turn} · ${read ? 'read' : 'unread'}` : status;

/**
A status's words, trimmed; a blank one reads `on it`.
*/
const wordsOf = (text: string): string => (text.trim() === '' ? 'on it' : text.trim());

/**
`life` after `move`, or the refusal when its state does not take the event. Pure: `life` is left as it was.
*/
const step = (life: Life, { text = '', type }: Move): Life | Refusal => {
  const state = stateOf(life);
  const next = turns[state][type];
  if (next === undefined) {
    return { refused: type, state };
  }
  const { activity, read, status, turn } = life;
  const from: Work = activity === undefined ? 'idle' : 'status';
  const work = next.startsWith('waiting') ? (works[from][type] ?? from) : 'idle';
  const words = type === 'agent.status' ? wordsOf(text) : activity;
  return {
    read,
    status,
    turn,
    ...lives[next],
    activity: work === 'idle' ? undefined : words,
  };
};

export {
  type Event,
  type Life,
  type Move,
  type Refusal,
  type State,
  type Turn,
  type Work,
  born,
  stateOf,
  step,
  turns,
  works,
};
