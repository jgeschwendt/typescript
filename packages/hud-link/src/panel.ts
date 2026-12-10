// The panel, by hand: a rail over the page's right edge lists every thread of it, a card expands its thread in place, and
// a pin opens its thread in a popover beside it; one thread is open at a time. Its machine is one table of views, its
// state the element's own (`threads`, `hovered`, `resolved`, `selected`), and everything it attaches lives one
// connection, on the element's `signal`.
import { isVisible, resolve } from './anchor.js';
import type { HudLink, Page, Thread } from './link.js';
import { follow, isContext, labelOf, lookOf, moveTo } from './pins.js';

// a message's age is told in days, hours or minutes, in milliseconds
const day = 86_400_000;
// the popover keeps this far from the viewport's edges, in pixels
const edge = 8;
// an edit's box opens this many lines high
const editRows = 3;
// a popover with no pin to stand beside floats this far from the viewport's bottom and left, in pixels
const floatBottom = 14;
const floatLeft = 364;
// from a pin's side to the popover beside it, in pixels
const gap = 12;
const hour = 3_600_000;
const minute = 60_000;
// at or under this width the rail is a bottom sheet and a popover stands under its pin, in pixels
const narrow = 700;
// the popover's width on a narrow screen at most, and beside the rail, in pixels
const popWidest = 420;
const popWidth = 330;
// the rail's width beside the page, in pixels
const railWidth = 380;
// a popover's top stands this far above its pin's, so its tie meets the pin, in pixels
const rise = 6;

/**
The units a message's age is told in, largest first, each in milliseconds.
*/
const units: [string, number][] = [
  ['d', day],
  ['h', hour],
  ['m', minute],
];

/**
How long ago `at` was, in its largest whole unit: `5d`, `3h`, `2m`, else `now`.
*/
const ago = (at: unknown): string => {
  const elapsed = Date.now() - Date.parse(String(at));
  const found = units.find(([, size]) => elapsed >= size);
  return found ? `${Math.floor(elapsed / found[1])}${found[0]}` : 'now';
};

/**
Where the thread stands open: `card` expanded in the rail, `popover` beside its pin, or `none`.
*/
type View = 'card' | 'none' | 'popover';

/**
What opens or closes a thread: `card` a rail card's click, `pin` a pin's click or any other selection, `again` a click on the open thread's own card or pin, `close` Escape, ✕ or the thread leaving the rail.
*/
type Cue = 'again' | 'card' | 'close' | 'pin';

/**
The views: every cue each view takes and the view it lands in; a cue a view does not list is refused there. A card and a popover never stand open together, so one thread is open at a time (㉔, ㉕).
*/
const views: Record<View, Partial<Record<Cue, View>>> = {
  card: { again: 'none', card: 'card', close: 'none', pin: 'popover' },
  none: { card: 'card', pin: 'popover' },
  popover: { again: 'none', card: 'card', close: 'none', pin: 'popover' },
};

/**
A message as the panel reads it: its author, its id and its words, when it was said and, once edited, when that was.
*/
type Message = { at?: unknown; author: string; edited?: unknown; id: string; text: string };

const isMessage = (value: unknown): value is Message =>
  typeof value === 'object' &&
  value !== null &&
  ['author', 'id', 'text'].every((key) => typeof Reflect.get(value, key) === 'string');

/**
A thread's messages, any that is not one dropped.
*/
const messagesOf = ({ messages }: Thread): Message[] =>
  Array.isArray(messages) ? messages.filter((each) => isMessage(each)) : [];

/**
A message of the user's being edited: its thread, the message, its words before, and the box holding the new ones.
*/
type Editing = { area: HTMLTextAreaElement; id: string; message: string; text: string };

/**
One connection's panel: the box it draws in, the rail's parts, the chip that opens a shut rail, the popover and its scroll; what is open (`view`, its thread `id`); each thread's reply box, kept across renders, the message being edited, the delete waiting on its second click (`asking`) and the threads whose reply was refused; the reads sent, by thread and latest message; the other pages as last counted; and `draw`, the panel's render.
*/
type Layer = {
  asking: string | undefined;
  // the selection a click found, before a pin under it selected anything
  before: string | undefined;
  box: HTMLElement;
  chip: HTMLButtonElement;
  // this page's server and counts when the other pages were last asked for
  counted: string;
  draw: () => void;
  editing: Editing | undefined;
  failed: Set<string>;
  fields: Map<string, HTMLTextAreaElement>;
  foot: HTMLElement;
  head: HTMLElement;
  id: string | undefined;
  link: HudLink;
  list: HTMLElement;
  pages: Page[];
  popover: HTMLElement;
  rail: HTMLElement;
  reads: Set<string>;
  root: ShadowRoot;
  scroll: HTMLElement;
  shut: boolean;
  // the open thread and its count of messages when last drawn, so a new one scrolls into view
  told: string;
  view: View;
};

/**
How an element is made: its `class` (empty for none), the `fields` set on it, the `data` in its dataset and the `attributes` on it.
*/
type Making<Tag extends keyof HTMLElementTagNameMap> = [
  string,
  Partial<HTMLElementTagNameMap[Tag]>?,
  Record<string, string>?,
  Record<string, string>?,
];

/**
An element of `tag`, made as `making` says, with `children` in it.
*/
const make = <Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  [kind, fields = {}, data = {}, attributes = {}]: Making<Tag>,
  ...children: (Node | string)[]
): HTMLElementTagNameMap[Tag] => {
  const element = Object.assign(document.createElement(tag), fields);
  Object.assign(element.dataset, data);
  const named = Object.entries({ ...attributes, ...(kind !== '' && { class: kind }) });
  for (const [name, value] of named) {
    element.setAttribute(name, value);
  }
  element.append(...children);
  return element;
};

/**
A span of `kind` saying `text`.
*/
const say = (kind: string, text: string): HTMLElement =>
  make('span', [kind, { textContent: text }]);

/**
A button of `kind` (`ico`, `lnk`, `send`) saying `text`, doing `act` on a click; `name` is its tooltip and accessible name, when its text is not.
*/
const buttonOf = (
  [kind, text, name]: [string, string, string?],
  act: () => void,
): HTMLButtonElement =>
  make('button', [
    kind,
    { onclick: act, textContent: text, type: 'button' },
    {},
    name === undefined ? {} : { 'aria-label': name, title: name },
  ]);

/**
Run a write, answering whether the server took it; one it refuses, or one cut off with its connection, changes nothing, and the next frame says what is.
*/
const wasTaken = async (write: Promise<unknown>): Promise<boolean> => {
  try {
    await write;
    return true;
  } catch {
    return false;
  }
};

/**
The element a thread is pinned to, when it is on the page the element shows.
*/
const elementOf = ({ view }: HudLink, { context }: Thread): Element | undefined =>
  isContext(context) ? resolve(context.selector, view.document) : undefined;

/**
Whether a thread's element is on the page the element shows, and shown; one that is not is unplaced.
*/
const isPlaced = (link: HudLink, thread: Thread): boolean => {
  const element = elementOf(link, thread);
  return element !== undefined && isVisible(element);
};

/**
Where a thread is pinned, in a reader's words: its element's tag and label, its selector without them.
*/
const whereOf = ({ context }: Thread): string =>
  isContext(context) ? `${context.tag} ${context.label}`.trim() || context.selector : 'no element';

const isOpen = ({ status }: Thread): boolean => status !== 'resolved';

const isYours = ({ status, turn }: Thread): boolean => status !== 'resolved' && turn === 'user';

const isUnread = (thread: Thread): boolean => {
  const { read } = thread;
  return read !== true && isYours(thread);
};

/**
The rail's and the chip's tally: the page's open threads and how many wait on the user, unread.
*/
const tallyOf = ({ threads }: HudLink): string => {
  const all = threads.values().toArray();
  const open = all.filter((thread) => isOpen(thread)).length;
  const unread = all.filter((thread) => isUnread(thread)).length;
  return `${open} open${unread > 0 ? ` · ${unread} unread` : ''}`;
};

/**
What a thread's badge says, by its look: the agent's status beside a spinner while its work is in flight.
*/
const said: Record<ReturnType<typeof lookOf>, (thread: Thread) => (Node | string)[]> = {
  agent: ({ read }) => [read === true ? 'agent · read' : 'agent · •'],
  read: () => ['you'],
  resolved: () => ['✓ resolved'],
  unread: () => ['you · unread'],
  work: ({ activity }) => [
    make('i', ['spin', { textContent: '◐' }, {}, { 'aria-hidden': 'true' }]),
    ` ${String(activity)}`,
  ],
};

/**
A thread's badge: whose turn it is and that side's receipt, the agent's status while its work is in flight, or resolved.
*/
const badgeOf = (thread: Thread): HTMLElement => {
  const look = lookOf(thread);
  return make('span', ['badge', {}, { look }], ...said[look](thread));
};

/**
A thread's number, as its pin's, dashed when the thread is unplaced.
*/
const numberOf = ({ link }: Layer, thread: Thread): HTMLElement =>
  make('span', [
    'num',
    { textContent: labelOf(link, thread) },
    { placed: String(isPlaced(link, thread)) },
  ]);

/**
Who said a message, in the panel's words: the user is `you`.
*/
const authorOf = ({ author }: Message): string => (author === 'user' ? 'you' : author);

/**
Run `submit` on Enter in a field, Shift+Enter a new line, and `cancel`, when there is one, on Escape, which is spent there.
*/
const keys = (area: HTMLTextAreaElement, [submit, cancel]: [() => void, (() => void)?]): void => {
  area.addEventListener('keydown', (event) => {
    if (cancel && event.key === 'Escape') {
      event.preventDefault();
      cancel();
    } else if (!event.shiftKey && !event.isComposing && event.key === 'Enter') {
      event.preventDefault();
      submit();
    }
  });
};

/**
A text box named `name`, its `fields` set.
*/
const areaOf = (fields: Partial<HTMLTextAreaElement>, name: string): HTMLTextAreaElement =>
  make('textarea', ['ta', fields, {}, { 'aria-label': name }]);

/**
Take `cue`, naming the thread `id`, and select what is open, or nothing: the pins follow the selection.
*/
const take = (layer: Layer, cue: Cue, id?: string): void => {
  layer.view = views[layer.view][cue] ?? layer.view;
  layer.id = layer.view === 'none' ? undefined : id;
  layer.asking = undefined;
  if (layer.editing?.id !== layer.id) {
    layer.editing = undefined;
  }
  layer.link.selected = layer.id;
};

/**
Take `cue` and draw what it changed.
*/
const go = (layer: Layer, cue: Cue, id?: string): void => {
  take(layer, cue, id);
  layer.draw();
};

/**
An edit's answer: taken, the edit ends; refused, the words stay in the box, marked failed.
*/
const edited = (layer: Layer, editing: Editing, isTaken: boolean): void => {
  Object.assign(editing.area.dataset, { failed: String(!isTaken) });
  if (isTaken && layer.editing === editing) {
    layer.editing = undefined;
  }
  layer.draw();
};

/**
Save the message being edited with `edit`: nothing is sent when its words are blank or as they were, which ends the edit too.
*/
const save = async (layer: Layer, editing: Editing): Promise<void> => {
  const { area, id, message, text } = editing;
  const words = area.value.trim();
  const isSame = words === '' || words === text;
  edited(layer, editing, isSame || (await wasTaken(layer.link.edit(id, message, words))));
};

/**
End the edit, its words dropped.
*/
const unedit = (layer: Layer): void => {
  layer.editing = undefined;
  layer.draw();
};

/**
Edit the user's own `message` of `thread`: its words in a box that holds the focus, Enter saving and Escape cancelling.
*/
const edit = (layer: Layer, thread: Thread, { id, text }: Message): void => {
  const area = areaOf({ rows: editRows, value: text }, 'Edit message');
  const editing = { area, id: thread.id, message: id, text };
  keys(area, [
    (): void => {
      void save(layer, editing);
    },
    (): void => {
      unedit(layer);
    },
  ]);
  layer.editing = editing;
  layer.draw();
  area.focus();
};

/**
The message being edited: its box and the line that says its keys, Cancel and Save.
*/
const editorOf = (layer: Layer, editing: Editing): HTMLElement =>
  make(
    'div',
    ['msg', {}, { author: 'user' }],
    editing.area,
    make(
      'div',
      ['meta'],
      say('', 'Enter saves · Esc cancels'),
      say('sp', ''),
      buttonOf(['lnk', 'Cancel'], () => {
        unedit(layer);
      }),
      buttonOf(['lnk', 'Save'], () => {
        void save(layer, editing);
      }),
    ),
  );

/**
Whether `message` is the user's latest on a thread the agent has not read yet.
*/
const isUnheard = (thread: Thread, message: Message): boolean => {
  const { read, turn } = thread;
  const latest = messagesOf(thread).at(-1);
  return read !== true && turn === 'agent' && isOpen(thread) && latest?.id === message.id;
};

/**
A message: who said it, how long ago, whether it was edited and, the user's latest while the agent has not read it, that; then its words. The user's own, on a thread not resolved, has an Edit.
*/
const messageOf = (layer: Layer, thread: Thread, message: Message): HTMLElement => {
  const { editing } = layer;
  if (editing?.message === message.id && editing.id === thread.id) {
    return editorOf(layer, editing);
  }
  const isOwn = message.author === 'user' && isOpen(thread);
  const unheard = make('span', [
    '',
    { textContent: '• unread by agent', title: 'not yet read by the agent' },
  ]);
  const editor = buttonOf(['lnk', 'Edit'], () => {
    edit(layer, thread, message);
  });
  const meta = make(
    'div',
    ['meta'],
    make('b', ['', { textContent: authorOf(message) }]),
    say('', ago(message.at)),
    ...(message.edited === undefined ? [] : [say('', '· edited')]),
    ...(isOwn && isUnheard(thread, message) ? [unheard] : []),
    say('sp', ''),
    ...(isOwn ? [editor] : []),
  );
  return make('div', ['msg', {}, { author: message.author }], meta, say('body', message.text));
};

/**
A reply's answer: taken, the box empties; refused, the words stay and the thread says its send failed. The box has the focus back either way.
*/
const replied = (
  layer: Layer,
  [id, area]: [string, HTMLTextAreaElement],
  isTaken: boolean,
): void => {
  area.disabled = false;
  if (isTaken) {
    area.value = '';
    layer.failed.delete(id);
  } else {
    layer.failed.add(id);
  }
  layer.draw();
  area.focus();
};

/**
Send the words in `area` as a reply on the thread `id`: nothing for none, nor while one is out.
*/
const send = async (layer: Layer, [id, area]: [string, HTMLTextAreaElement]): Promise<void> => {
  const text = area.value.trim();
  if (text === '' || area.disabled) {
    return;
  }
  area.disabled = true;
  replied(layer, [id, area], await wasTaken(layer.link.reply(id, text)));
};

/**
The thread `id`'s reply box, made on its first draw and kept, so its words and its focus survive every render.
*/
const fieldOf = (layer: Layer, id: string): HTMLTextAreaElement => {
  const kept = layer.fields.get(id);
  if (kept) {
    return kept;
  }
  const area = areaOf(
    { placeholder: 'Reply · Enter sends · Shift+Enter newline', rows: 2 },
    'Reply',
  );
  keys(area, [
    (): void => {
      void send(layer, [id, area]);
    },
  ]);
  layer.fields.set(id, area);
  return area;
};

/**
Resolve or reopen, then delete, which asks first: Yes deletes, No keeps it.
*/
const toolsOf = (layer: Layer, thread: Thread): HTMLElement[] => {
  const { link } = layer;
  const { id } = thread;
  const resolver = isOpen(thread)
    ? buttonOf(['lnk', '✓ Resolve'], () => {
        void wasTaken(link.resolve(id));
      })
    : buttonOf(['lnk', '↺ Reopen'], () => {
        void wasTaken(link.reopen(id));
      });
  if (layer.asking !== id) {
    return [
      resolver,
      buttonOf(['lnk', 'Delete thread'], () => {
        layer.asking = id;
        layer.draw();
      }),
    ];
  }
  return [
    resolver,
    say('err', 'Delete thread?'),
    buttonOf(['lnk err', 'Yes'], () => {
      layer.asking = undefined;
      void wasTaken(link.delete(id));
    }),
    buttonOf(['lnk', 'No'], () => {
      layer.asking = undefined;
      layer.draw();
    }),
  ];
};

/**
Under a thread's messages: its reply box (none once resolved), a refused send's line, its tools and Send.
*/
const composerOf = (layer: Layer, thread: Thread): HTMLElement => {
  const { id } = thread;
  const area = isOpen(thread) ? [fieldOf(layer, id)] : [];
  const failed = layer.failed.has(id)
    ? [say('err', '✕ send failed · your words are kept · Enter retries')]
    : [];
  const sends = area.map((field) =>
    buttonOf(['send', 'Send ↵'], () => {
      void send(layer, [id, field]);
    }),
  );
  const tools = make('div', ['meta'], ...toolsOf(layer, thread), say('sp', ''), ...sends);
  return make('div', ['comp'], ...area, ...failed, tools);
};

/**
A rail card's click: its thread expands in the rail, any popover closed, and its element comes into view; on the card already open, it collapses.
*/
const onCard = (layer: Layer, thread: Thread): void => {
  const { id } = thread;
  go(layer, layer.id === id && layer.view === 'card' ? 'again' : 'card', id);
  if (layer.view === 'card') {
    elementOf(layer.link, thread)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
};

/**
A card's head: the thread's number, badge, where it is pinned and its latest message's age, then, collapsed, that message.
*/
const headOf = (layer: Layer, thread: Thread, isExpanded: boolean): HTMLElement => {
  const last = messagesOf(thread).at(-1);
  const where = isPlaced(layer.link, thread) ? whereOf(thread) : `⌀ unplaced · ${whereOf(thread)}`;
  const head = make(
    'button',
    [
      'head',
      {
        onclick: (): void => {
          onCard(layer, thread);
        },
        type: 'button',
      },
      {},
      { 'aria-expanded': String(isExpanded) },
    ],
    numberOf(layer, thread),
    badgeOf(thread),
    say('where', where),
    say('mut', ago(last?.at)),
  );
  if (last && !isExpanded) {
    const author = make('b', ['', { textContent: authorOf(last) }]);
    head.append(make('span', ['cprev'], author, ` ${last.text}`));
  }
  return head;
};

/**
A box thread's image, fitted to the width, its URL read against the server's, over `http` where the server's is `ws`: a click does nothing, the browser's own image menu opens it. None for a thread without one.
*/
const imageOf = ({ link }: Layer, { image }: Thread): HTMLElement[] => {
  const url = typeof image === 'string' ? URL.parse(image, link.server) : undefined;
  if (!url) {
    return [];
  }
  url.protocol = url.protocol.replace('ws', 'http');
  return [make('img', ['shot', { alt: 'screenshot of the box', src: url.href }])];
};

/**
A thread's card in the rail: its head and, expanded, its box's image, every message and the reply box. The pointer on it lights its pin.
*/
const cardOf = (layer: Layer, thread: Thread): HTMLElement => {
  const { link } = layer;
  const { id } = thread;
  const isExpanded = layer.id === id && layer.view === 'card';
  const data = {
    hovered: String(id === link.hovered),
    id,
    look: lookOf(thread),
    open: String(isExpanded),
  };
  const messages = messagesOf(thread).map((message) => messageOf(layer, thread, message));
  const expanded = isExpanded
    ? [make('div', ['rthread'], ...imageOf(layer, thread), ...messages, composerOf(layer, thread))]
    : [];
  const card = make('section', ['card', {}, data], headOf(layer, thread, isExpanded), ...expanded);
  card.addEventListener('pointerenter', () => {
    link.hovered = id;
  });
  card.addEventListener('pointerleave', () => {
    link.hovered = undefined;
  });
  return card;
};

/**
Go to the page at `href` in the frame, when the page is framed, so the shell and its panel stay; unframed, the link goes as any link does.
*/
const onPage = ({ view: { frame } }: HudLink, event: MouseEvent, href: string): void => {
  if (!frame) {
    return;
  }
  event.preventDefault();
  frame.src = href;
};

/**
The rail's foot: every other page with open threads, how many, and how many wait on the user, each a link there.
*/
const footOf = ({ link, pages }: Layer): HTMLElement[] =>
  pages
    .filter(({ open, page }) => open > 0 && page !== link.view.window.location.pathname)
    .map(({ open, page, yours }) => {
      const count = `${open} open${yours > 0 ? ` · ${yours} waiting on you` : ''}`;
      const onclick = (event: MouseEvent): void => {
        onPage(link, event, page);
      };
      return make('a', ['page', { href: page, onclick }], say('where', page), say('mut', count));
    });

/**
The rail's head: the tally, the picker's +, the `resolved` filter and ✕.
*/
const drawHead = (layer: Layer): void => {
  const { link } = layer;
  const all = link.threads.values().toArray();
  const resolved = all.filter((thread) => !isOpen(thread)).length;
  const filter = make('input', ['', { checked: link.resolved, type: 'checkbox' }]);
  filter.addEventListener('change', () => {
    link.resolved = filter.checked;
  });
  layer.head.replaceChildren(
    make('b', ['', { textContent: 'hud' }]),
    say('mut', tallyOf(link)),
    say('sp', ''),
    buttonOf(['ico', '+', 'Comment on the page (c)'], () => {
      link.pick();
    }),
    make('label', ['chk'], filter, `Show resolved${resolved > 0 ? ` (${resolved})` : ''}`),
    buttonOf(['ico', '✕', 'Close the rail'], () => {
      layer.shut = true;
      layer.draw();
    }),
  );
};

/**
The rail: its head, a card per thread shown, or a line saying there is none, and its foot.
*/
const drawRail = (layer: Layer, shown: Thread[]): void => {
  drawHead(layer);
  const cards = shown.map((thread) => cardOf(layer, thread));
  const empty = say('empty', 'No open threads on this page.');
  layer.list.replaceChildren(...(cards.length > 0 ? cards : [empty]));
  const foot = footOf(layer);
  layer.foot.hidden = foot.length === 0;
  layer.foot.replaceChildren(say('mut', 'other pages'), ...foot);
};

/**
Where a popover stands beside the pin at `pin` in a viewport `room` wide: on its right, on its left where the right has no room, else, and always on a narrow screen, under it.
*/
const beside = (pin: DOMRect, [room, width]: [number, number]): [number, number, string] => {
  const isWide = room > narrow;
  if (isWide && pin.right + gap + width <= room - edge) {
    return [pin.right + gap, pin.top - rise, 'right'];
  }
  if (isWide && pin.left - gap - width >= edge) {
    return [pin.left - gap - width, pin.top - rise, 'left'];
  }
  const left = Math.min(room - width - edge, pin.right - width);
  return [Math.max(edge, left), pin.bottom + edge, 'below'];
};

/**
Where the popover stands, `height` high and `width` wide in a viewport `room` wide: beside the pin of the thread `id` while it is shown, else floating low on the left.
*/
const spotOf = (
  { root }: Layer,
  id: string,
  [room, width, height]: [number, number, number],
): [number, number, string] => {
  const pin = root.querySelector<HTMLElement>(`#pins button[data-id="${CSS.escape(id)}"]`);
  if (pin && pin.hidden !== true) {
    return beside(pin.getBoundingClientRect(), [room, width]);
  }
  const left = Math.min(room - width - edge, floatLeft);
  return [Math.max(edge, left), innerHeight - height - floatBottom, 'float'];
};

/**
The room the rail leaves the page, its whole width while the rail is shut or a bottom sheet, and the popover's width in it: wider on a narrow screen, inside its edges.
*/
const roomOf = ({ shut }: Layer): [number, number] => {
  const room = innerWidth - (shut || innerWidth <= narrow ? 0 : railWidth);
  return [room, room <= narrow ? Math.min(popWidest, room - 2 * edge) : popWidth];
};

/**
Put the popover beside its thread's pin, in the room the rail leaves, inside the viewport; with no pin shown it floats low on the left. Its tie to the pin is drawn only where it stands beside it.
*/
const place = (layer: Layer): void => {
  const { id, popover } = layer;
  if (id === undefined || popover.hidden === true) {
    return;
  }
  const [room, width] = roomOf(layer);
  Object.assign(popover.style, { width: `${width}px` });
  const { height } = popover.getBoundingClientRect();
  const [left, top, side] = spotOf(layer, id, [room, width, height]);
  const fitted = Math.max(edge, Math.min(top, innerHeight - edge - height));
  // in the element's own viewport, beside the pin wherever the page is
  moveTo({ box: layer.box }, popover, { left, top: fitted });
  Object.assign(popover.dataset, { side: fitted === top ? side : 'none' });
};

/**
Scroll the popover to its latest message when one arrives, or when another thread opens in it.
*/
const scrolled = (layer: Layer, told: string): void => {
  if (told === layer.told) {
    return;
  }
  layer.told = told;
  layer.scroll.scrollTop = layer.scroll.scrollHeight;
};

/**
The popover: a bar with the thread's number, badge, where it is pinned and ✕; its box's image; an unplaced thread's note; its messages, scrolled to the latest when one arrives; and the reply box.
*/
const drawPopover = (layer: Layer, thread: Thread | undefined): void => {
  const { popover, scroll } = layer;
  popover.hidden = thread === undefined;
  if (thread === undefined) {
    return;
  }
  const messages = messagesOf(thread);
  const unplaced = say('note', `⌀ unplaced · ${whereOf(thread)} is not on this page`);
  const close = buttonOf(['ico', '✕', 'Close'], () => {
    go(layer, 'close');
  });
  const where = say('where', whereOf(thread));
  scroll.replaceChildren(...messages.map((message) => messageOf(layer, thread, message)));
  popover.replaceChildren(
    make('div', ['bar'], numberOf(layer, thread), badgeOf(thread), where, say('sp', ''), close),
    ...imageOf(layer, thread),
    ...(isPlaced(layer.link, thread) ? [] : [unplaced]),
    scroll,
    composerOf(layer, thread),
  );
  scrolled(layer, `${thread.id}:${messages.length}`);
  place(layer);
};

/**
The open thread, `undefined` for none.
*/
const opened = ({ id, link }: Layer): Thread | undefined =>
  id === undefined ? undefined : link.threads.get(id);

/**
Mark the open thread read when a visible tab shows it waiting on the user, unread: once per latest message, never a second time, which the server refuses.
*/
const readShown = (layer: Layer): void => {
  const thread = opened(layer);
  if (thread === undefined || document.visibilityState !== 'visible' || !isUnread(thread)) {
    return;
  }
  const key = `${thread.id}:${messagesOf(thread).at(-1)?.id}`;
  if (layer.reads.has(key)) {
    return;
  }
  layer.reads.add(key);
  void wasTaken(layer.link.read(thread.id));
};

/**
Give the focus back to the field that held it before a render moved it, with its selection.
*/
const refocus = ({ root }: Layer, active: Element | null): void => {
  if (
    !(active instanceof HTMLTextAreaElement) ||
    root.activeElement === active ||
    !active.isConnected
  ) {
    return;
  }
  const { selectionEnd, selectionStart } = active;
  active.focus({ preventScroll: true });
  active.setSelectionRange(selectionStart, selectionEnd);
};

/**
The rail while it is open, over the page unframed and beside the frame framed (㉖), the frame told which (`data-rail`) so it takes the width, or the height, the rail leaves; and the chip, with the tally, shown while it is shut.
*/
const drawChip = ({ chip, link, rail, shut }: Layer): void => {
  rail.hidden = shut;
  chip.hidden = !shut;
  chip.textContent = `hud · ${tallyOf(link)}`;
  Object.assign(link.view.frame?.dataset ?? {}, { rail: shut ? 'shut' : 'open' });
};

/**
Draw the panel: what is open closed when its thread has left the rail, the rail shown while open and the chip while it is shut, the rail and the popover, the focus where it was, and the open thread read when it should be.
*/
const render = (layer: Layer): void => {
  const { link, root } = layer;
  const shown = link.threads
    .values()
    .filter((thread) => link.resolved || isOpen(thread))
    .toArray();
  if (layer.id !== undefined && shown.every(({ id }) => id !== layer.id)) {
    take(layer, 'close');
  }
  const active = root.activeElement;
  drawChip(layer);
  drawRail(layer, shown);
  drawPopover(layer, layer.view === 'popover' ? opened(layer) : undefined);
  refocus(layer, active);
  readShown(layer);
};

/**
A selection the panel did not make, a pin's click or any component's: its thread opens in the popover, or none closes what is open.
*/
const onSelected = (layer: Layer): void => {
  const { selected } = layer.link;
  if (selected !== layer.id) {
    go(layer, selected === undefined ? 'close' : 'pin', selected);
  }
};

const isPin = (node: EventTarget): node is HTMLElement =>
  node instanceof HTMLElement && node.matches('#pins button[data-id]');

/**
A click on the open thread's pin, which selected nothing new: its popover closes, or its expanded card gives way to the popover (㉕).
*/
const onPin = (layer: Layer, event: Event): void => {
  const pin = event.composedPath().find((node) => isPin(node));
  if (pin === undefined) {
    return;
  }
  const { id } = pin.dataset;
  if (id !== undefined && id === layer.before) {
    go(layer, layer.id === id && layer.view === 'popover' ? 'again' : 'pin', id);
  }
};

/**
The other pages, as the server counts them; none when it refuses, or there is no server to ask.
*/
const counted = async (link: HudLink): Promise<Page[]> => {
  try {
    return await link.pages();
  } catch {
    return [];
  }
};

/**
The other pages, drawn in the rail's foot.
*/
const listed = (layer: Layer, pages: Page[]): void => {
  layer.pages = pages;
  layer.draw();
};

/**
Ask the server for the other pages when this page's server or counts changed since it was last asked; a refusal, or no server, lists none.
*/
const recount = async (layer: Layer): Promise<void> => {
  const { link } = layer;
  const all = link.threads.values().toArray();
  const open = all.filter((thread) => isOpen(thread)).length;
  const yours = all.filter((thread) => isYours(thread)).length;
  const now = `${link.server?.href} ${open} ${yours}`;
  if (now === layer.counted) {
    return;
  }
  layer.counted = now;
  listed(layer, await counted(link));
};

/**
The pointer on a pin or a card lights both: each card says whether its thread is hovered.
*/
const onHovered = ({ link, list }: Layer): void => {
  for (const card of list.querySelectorAll<HTMLElement>('.card')) {
    const { id } = card.dataset;
    Object.assign(card.dataset, { hovered: String(id === link.hovered) });
  }
};

/**
Escape closes what is open, unless something nearer spent it first: compose, the picker, an edit.
*/
const onKey = (layer: Layer, event: Event): void => {
  // read by name: a key pressed in a frame is that window's KeyboardEvent, not this one's
  const isEscape = Reflect.get(event, 'key') === 'Escape';
  if (isEscape && !event.defaultPrevented && layer.view !== 'none') {
    go(layer, 'close');
  }
};

/**
Each page the element shows, as it shows it: the popover follows its pin as the page moves, Escape is heard in the page as around it, and the panel is drawn again, its unplaced threads and its foot read against the new page; all of it, but the drawing, lives the page's load.
*/
const onView = (layer: Layer): void => {
  const { view } = layer.link;
  follow(view, () => {
    place(layer);
  });
  // the element's own document is heard for the whole connection
  if (view.document !== document) {
    view.document.addEventListener(
      'keydown',
      (event) => {
        onKey(layer, event);
      },
      { signal: view.signal },
    );
  }
  layer.draw();
};

/**
Hear the element, the page and the keys for one connection: a render on each of the element's events, the other pages counted again as the threads change, a read once the tab is shown, Escape, a pin's click, and each page the element shows; when the `signal` aborts all of it goes.
*/
const listen = (layer: Layer): void => {
  const { link, root } = layer;
  const { signal } = link;
  const heard: [EventTarget, string, (event: Event) => void][] = [
    [
      document,
      'keydown',
      (event): void => {
        onKey(layer, event);
      },
    ],
    [
      document,
      'visibilitychange',
      (): void => {
        readShown(layer);
      },
    ],
    [
      link,
      'hovered',
      (): void => {
        onHovered(layer);
      },
    ],
    [link, 'resolved', layer.draw],
    [
      link,
      'selected',
      (): void => {
        onSelected(layer);
      },
    ],
    [
      link,
      'threads',
      (): void => {
        layer.draw();
        void recount(layer);
      },
    ],
    [
      link,
      'view',
      (): void => {
        onView(layer);
      },
    ],
    [
      root,
      'click',
      (event): void => {
        onPin(layer, event);
      },
    ],
  ];
  for (const [target, name, hear] of heard) {
    target.addEventListener(name, hear, { signal });
  }
  // ahead of the pin's own click: the selection before it, so a click on the open thread's pin is told apart
  root.addEventListener(
    'click',
    () => {
      layer.before = link.selected;
    },
    { capture: true, signal },
  );
  signal.addEventListener('abort', () => {
    layer.box.remove();
  });
};

/**
Put the panel on `link`, in its shadow `root`, for one connection: the rail open beside the page, every thread of it listed, and the other pages asked for; all of it ends when the element's `signal` aborts.
*/
const panel = (link: HudLink, root: ShadowRoot): void => {
  const layer: Layer = {
    asking: undefined,
    before: undefined,
    box: make('div', ['', { id: 'panel' }]),
    chip: make('button', ['chip', { type: 'button' }]),
    counted: '',
    draw: (): void => {
      render(layer);
    },
    editing: undefined,
    failed: new Set(),
    fields: new Map(),
    foot: make('nav', ['foot', {}, {}, { 'aria-label': 'other pages' }]),
    head: make('div', ['rbar']),
    id: undefined,
    link,
    list: make('div', ['rscroll']),
    pages: [],
    popover: make('section', [
      '',
      { hidden: true, id: 'popover' },
      {},
      { 'aria-label': 'hud thread' },
    ]),
    rail: make('aside', ['', { id: 'rail' }, {}, { 'aria-label': 'hud threads' }]),
    reads: new Set(),
    root,
    scroll: make('div', ['scroll']),
    shut: false,
    told: '',
    view: 'none',
  };
  layer.chip.addEventListener('click', () => {
    layer.shut = false;
    layer.draw();
  });
  layer.rail.append(layer.head, layer.list, layer.foot);
  layer.box.append(layer.rail, layer.chip, layer.popover);
  root.append(layer.box);
  listen(layer);
  onSelected(layer);
  onView(layer);
  void recount(layer);
};

export { type Cue, type View, panel, views };
