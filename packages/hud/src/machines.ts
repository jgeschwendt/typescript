import { type StateValue, assign, createMachine, setup } from 'xstate';
import type { Thread } from './mount.js';

/**
A dotted state id, `open.waiting.queued`, as the machine's state value, and back.
*/
const nest = ([head = '', ...rest]: string[]): StateValue =>
  rest.length === 0 ? head : { [head]: nest(rest) };
const dotted = (value: StateValue): string =>
  typeof value === 'string'
    ? value
    : Object.entries(value)
        .map(([key, inner]) => `${key}.${dotted(inner ?? '')}`)
        .join('.');

/**
Where a thread sits: the page's path, the element it is pinned to, and a place in that element, in percent of
it: a point, or with `width` and `height` a box dragged out from that corner.
*/
type Anchor = Pick<Thread, 'page' | 'selector' | 'x' | 'y'> & { height?: number; width?: number };
type Aim = Omit<Anchor, 'page'>;

/**
What the agent says it is at while in `open.status`, in its own word: `thinking`, `planning`, `reading the diff`; `on it` when it says nothing.
*/
type Context = Anchor & { activity?: string | undefined };

type ThreadEvent =
  | ({ type: 'user.anchor' } & Aim)
  | { text: string; type: 'agent.status' }
  | {
      type:
        | 'agent.read'
        | 'agent.reply'
        | 'agent.resolve'
        | 'delete'
        | 'reopen'
        | 'user.edit'
        | 'user.read'
        | 'user.reply'
        | 'user.resolve';
    };

/**
A value standing in for its type, unnarrowed, where xstate's `setup` reads only the type.
*/
const witness = <Type>(value: Type): Type => value;

const activityOf = (text = ''): string => (text.trim() === '' ? 'on it' : text.trim());

const answerable = {
  'agent.reply': '#thread.open.yours.unread',
  'agent.resolve': '#thread.resolved',
  'agent.status': { actions: 'say', target: '#thread.open.status' },
} as const;

/**
A thread's life, the turn inside it: `waiting` on the agent, `status` by the agent's own word, or `yours`.
The owner adds one by pinning a first comment to a spot or a box on a page, its anchor, which starts it queued; a drag re-pins it anywhere in its life without changing whose move it is.
Receipts both ways: the owner's comment waits `queued` until the agent reads it, the agent's answer `unread`
until the owner does; each then `read`. The owner may speak again from anywhere in `open`, an edit queueing like
a new comment; a queued comment leaves the agent one move, reading it, and only then may it post status, answer or
resolve. The agent's turn: read, one or more statuses, then a reply or resolve, which clears the status.
*/
const thread = setup({
  actions: {
    clear: assign({ activity: undefined }),
    pin: assign(({ event }) =>
      event.type === 'user.anchor'
        ? {
            height: event.height,
            selector: event.selector,
            width: event.width,
            x: event.x,
            y: event.y,
          }
        : {},
    ),
    // the agent's status, kept only while in `open.status`: its exit clears it
    say: assign(({ event }) =>
      event.type === 'agent.status' ? { activity: activityOf(event.text) } : {},
    ),
  },
  types: {
    context: witness<Context>({ page: '', selector: '', x: 0, y: 0 }),
    events: witness<ThreadEvent>({ type: 'delete' }),
    input: witness<Anchor>({ page: '', selector: '', x: 0, y: 0 }),
  },
}).createMachine({
  context: ({ input }) => input,
  id: 'thread',
  initial: 'open',
  on: { 'user.anchor': { actions: 'pin' } },
  states: {
    deleted: { type: 'final' },
    open: {
      initial: 'waiting',
      on: {
        delete: 'deleted',
        'user.edit': '.waiting.queued',
        'user.reply': '.waiting.queued',
        'user.resolve': 'resolved',
      },
      states: {
        // the owner speaking mid-status keeps it: only the agent's reply or resolve ends a status;
        // a self target, not a targetless one, which `can` reports as not taken
        status: {
          exit: 'clear',
          on: {
            ...answerable,
            'user.edit': '#thread.open.status',
            'user.reply': '#thread.open.status',
          },
        },
        waiting: {
          initial: 'queued',
          states: {
            queued: { on: { 'agent.read': 'read' } },
            read: { on: answerable },
          },
        },
        yours: {
          initial: 'unread',
          on: answerable,
          states: {
            read: {},
            unread: { on: { 'user.read': 'read' } },
          },
        },
      },
    },
    resolved: {
      on: {
        delete: 'deleted',
        reopen: 'open.yours',
        'user.edit': 'open.waiting.queued',
        'user.reply': 'open.waiting.queued',
      },
    },
  },
});

type LayerEvent =
  | { aim?: Aim; type: 'release' }
  | { id: string; type: 'select' }
  | { index: number; type: 'actions.toggle' }
  | {
      type:
        | 'actions.close'
        | 'cancel'
        | 'close'
        | 'deselect'
        | 'dock'
        | 'link.server'
        | 'link.static'
        | 'link.toggle'
        | 'menu.close'
        | 'menu.toggle'
        | 'move'
        | 'pick'
        | 'pop'
        | 'press'
        | 'resolved.toggle'
        | 'restore'
        | 'scope.all'
        | 'scope.page'
        | 'send';
    };

// a release while picking ends the aim: a click pins a point, a drag a box
const aimed = { actions: 'aim', target: 'composing' } as const;

/**
The comment layer of one tab: its `link` to a server or the browser alone, its pointer, one mode at a time, and beside it the panel and the thread it shows, and the panel, which may `pop` out into a Picture-in-Picture window and `dock` back, and its filter: the `menu` that holds it, beside it the thread view's `actions` menu, of the one message `menuFor` (only one menu open at a time, the filter's included), the `scope` (this `page` or `all` pages) and whether `resolved` threads are `hidden` or `shown`.
All are this tab's alone, never sent, so two tabs look at different threads; a reload restores them from the tab's snapshot, the menu closed, and a panel that was `pip` `parked` (docked until the tab's next gesture pops it out again).
Choosing a scope or toggling resolved leaves the menu open.
*/
const layer = setup({
  actions: {
    aim: assign({ aim: ({ event }) => (event.type === 'release' ? event.aim : undefined) }),
    ask: assign({
      menuFor: ({ event }) => (event.type === 'actions.toggle' ? event.index : undefined),
    }),
    choose: assign({ selected: ({ event }) => (event.type === 'select' ? event.id : undefined) }),
  },
  guards: {
    same: ({ context, event }) =>
      event.type === 'actions.toggle' && event.index === context.menuFor,
  },
  types: {
    context: witness<{ aim?: Aim; menuFor?: number; selected?: string }>({}),
    events: witness<LayerEvent>({ type: 'close' }),
  },
}).createMachine({
  context: {},
  id: 'layer',
  states: {
    // the thread view's actions menu: one menu at a time, so opening it shuts the filter's and the reverse
    actions: {
      initial: 'closed',
      states: {
        closed: { on: { 'actions.toggle': { actions: 'ask', target: 'open' } } },
        // the same message's toggle shuts it, another's moves it
        open: {
          on: {
            'actions.close': 'closed',
            'actions.toggle': [{ guard: 'same', target: 'closed' }, { actions: 'ask' }],
            close: 'closed',
            deselect: 'closed',
            'menu.toggle': 'closed',
            restore: 'closed',
            select: 'closed',
          },
        },
      },
    },
    // where the tab's threads live: `server` (a hud server's, over its socket), `local` (this browser's, nothing sent or received), or `static` (no server on the page, always local, no toggle); the page says which it has on mount and a persisted `local` survives it
    link: {
      initial: 'static',
      states: {
        local: { on: { 'link.static': 'static', 'link.toggle': 'server' } },
        server: { on: { 'link.static': 'static', 'link.toggle': 'local' } },
        static: { on: { 'link.server': 'server' } },
      },
    },
    menu: {
      initial: 'closed',
      states: {
        closed: { on: { 'menu.toggle': 'open' } },
        open: {
          on: {
            'actions.toggle': 'closed',
            close: 'closed',
            'menu.close': 'closed',
            'menu.toggle': 'closed',
            restore: 'closed',
          },
        },
      },
    },
    panel: {
      initial: 'closed',
      states: {
        closed: { on: { select: { actions: 'choose', target: 'open' } } },
        // a thread the filter hides leaves the panel open on its list
        open: {
          on: {
            close: { actions: 'choose', target: 'closed' },
            deselect: { actions: 'choose' },
            pop: 'pip',
            select: { actions: 'choose' },
          },
        },
        // a reload closed the pip window and a new one needs a user gesture: the panel shows docked, as `open`, and the tab's next gesture `pop`s it back out; a refused window `dock`s it
        parked: {
          on: {
            close: { actions: 'choose', target: 'closed' },
            deselect: { actions: 'choose' },
            dock: 'open',
            pop: 'pip',
            select: { actions: 'choose' },
          },
        },
        // the panel floats in a Picture-in-Picture window; a reload closes it, so it restores `parked`
        pip: {
          on: {
            close: { actions: 'choose', target: 'closed' },
            deselect: { actions: 'choose' },
            dock: 'open',
            restore: 'parked',
            select: { actions: 'choose' },
          },
        },
      },
    },
    pointer: {
      initial: 'idle',
      states: {
        // a drag out of a box, past the slop; a reload loses its pointer-up and leaves the tab picking
        boxing: { on: { release: aimed, restore: 'picking' } },
        composing: { on: { cancel: 'idle', pick: 'picking', send: 'idle' } },
        // a drag cannot outlive a reload: its pointer-up is lost, so the restored tab lets go
        dragging: { on: { release: 'idle', restore: 'idle' } },
        idle: { on: { pick: 'picking', press: 'pressing' } },
        // pressed while picking, still inside the slop: a release here is a click
        marking: { on: { move: 'boxing', release: aimed, restore: 'picking' } },
        picking: { on: { cancel: 'idle', pick: 'idle', press: 'marking' } },
        pressing: { on: { move: 'dragging', release: 'idle', restore: 'idle' } },
      },
    },
    resolved: {
      initial: 'hidden',
      states: {
        hidden: { on: { 'resolved.toggle': 'shown' } },
        shown: { on: { 'resolved.toggle': 'hidden' } },
      },
    },
    scope: {
      initial: 'page',
      states: {
        all: { on: { 'scope.page': 'page' } },
        page: { on: { 'scope.all': 'all' } },
      },
    },
  },
  type: 'parallel',
});

/**
One comment box's draft, kept in the tab: every keystroke is saved there and never sent; only `send` reaches the
server. The tab's machines persist their snapshots, so a hot or a browser reload restores them as they were.
*/
const draft = createMachine({
  id: 'draft',
  initial: 'empty',
  states: {
    drafting: { on: { clear: 'empty', send: 'sending', type: 'drafting' } },
    empty: { on: { type: 'drafting' } },
    failed: { on: { clear: 'empty', send: 'sending', type: 'drafting' } },
    sending: { on: { ack: 'empty', fail: 'failed' } },
  },
});

const BACKOFF_MS = 1000;

/**
The client's socket: live, or reconnecting after a fixed second.
*/
const socket = createMachine({
  id: 'socket',
  initial: 'connecting',
  states: {
    backoff: { after: { [BACKOFF_MS]: 'connecting' } },
    connecting: { on: { close: 'backoff', open: 'live' } },
    live: { on: { close: 'backoff' } },
  },
});

export { dotted, draft, layer, nest, socket, thread, type ThreadEvent };
