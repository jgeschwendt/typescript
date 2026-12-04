import { type Actor, type Snapshot, type StateValue, createActor, transition } from 'xstate';
import {
  type Pin,
  type Span,
  boxOf,
  holding,
  nearest,
  pinOf,
  placeOf,
  resolve,
  selectorFor,
  visible,
} from './anchor.js';
import {
  check,
  dock,
  funnel,
  glyph,
  linked,
  more,
  pencil,
  pop,
  spinner,
  trash,
  unlinked,
} from './glyph.js';
import {
  type ThreadEvent,
  dotted,
  draft as draftMachine,
  layer as layerMachine,
  nest,
  thread as threadMachine,
} from './machines.js';
import { type Rect, type View, paint } from './shot.js';
import { css } from './style.js';

type Message = {
  at: string;
  author: 'agent' | 'user';
  edited?: string;
  text: string;
};

type Thread = {
  // what the agent says it is at, shown while the thread is `open.status`
  activity?: string;
  // what a text-only reader needs to know the pinned element, `img "Five stations…" · under "Data root"`
  context?: string;
  height?: number;
  id: string;
  // what the page attached to the comment through `hud:context`, for the agent to read
  inspect?: Inspect | undefined;
  messages: Message[];
  page: string;
  selector: string;
  // a box thread's screenshot: a URL on the server, a PNG data URL in the `open` frame that carries it
  shot?: string;
  // the thread machine's dotted state, `open.waiting.queued`
  state: string;
  status: 'open' | 'resolved';
  width?: number;
  x: number;
  y: number;
};

type Aimed = Pick<Thread, 'height' | 'selector' | 'width' | 'x' | 'y'>;

// what a page attaches to a comment: a JSON-serializable object, a canvas figure's camera, view and picked object
type Inspect = Record<string, unknown>;
type Point = { x: number; y: number };

/**
Each `hud:<name>` event's `detail`, dispatched on the `<hud-link>` host, bubbling, composed and cancelable: a host that
could not send it calls `preventDefault`, and the words stay in their box.
*/
type HudEvents = {
  /**
  a page script's request, dispatched by it on the host (nothing sends it): an agent's move on thread `id` — `read`, `status` (with `text`), `reply` (with `text`), `resolve` or `delete` — applied to this layer's own threads through the thread machine, as the server applies it; cancelled when the thread is not here or the machine does not take the move. For a page with no server, whose threads the page keeps
  */
  agent: { id: string; text?: string; type: 'delete' | 'read' | 'reply' | 'resolve' | 'status' };
  anchor: {
    height?: number;
    id: string;
    inspect?: Inspect | undefined;
    selector: string;
    width?: number;
    x: number;
    y: number;
  };
  /**
  a page script's request, dispatched by it on the host (nothing sends it): aim a point comment at `target`, `x` and `y` percent of its box (default 50), and open the compose box there; an open thread of this page already on `target` is shown instead, as `hud:show` does
  */
  compose: { target: Element; x?: number; y?: number };
  /**
  dispatched on the picked element, not the host, as a comment is aimed (client coordinates, `rect` for a box): a listener calls `attach(state)` synchronously and the state rides the comment as `inspect`; several attaches shallow-merge
  */
  context: { attach: (state: Inspect) => void; point: Point; rect?: Rect };
  delete: { id: string };
  edit: { id: string; index: number; text: string };
  open: {
    height?: number;
    inspect?: Inspect | undefined;
    selector: string;
    shot?: string;
    text: string;
    width?: number;
    x: number;
    y: number;
  };
  /**
  a page script's request, dispatched by it on the host (nothing sends it): the viewport `rect` painted at `scale`
  */
  paint: { done: (url: string) => void; rect: Rect; scale?: number };
  read: { id: string };
  reopen: { id: string };
  reply: { id: string; text: string };
  resolve: { id: string };
  select: { id: string };
  /**
  a page script's request, dispatched by it on the host (nothing sends it): select the thread `id` and open the panel on it, as a pin click does, answered by `hud:select`
  */
  show: { id: string };
  /**
  the tab's layer machine, on mount and after every transition: its snapshot's `value`, one state a region (`panel`, `pointer`, `menu`, `actions`, `scope`, `resolved`, `link`), and the `draft` anchor of the comment being composed (`selector`, `x`, `y`, a box's `width` and `height`, as a thread's), absent when none is
  */
  state: { draft: Aimed | undefined; value: StateValue };
  /**
  the layer's thread list, on mount and whenever it changes, from the host's `threads`, a server frame or a local move alike: for a page script that draws the threads, such as the docs figure
  */
  threads: { threads: Thread[] };
  /**
  the panel's filter, on mount and whenever it changes
  */
  view: { resolved: 'hidden' | 'shown'; scope: 'all' | 'page' };
};

type HudEventMap = { [Name in keyof HudEvents as `hud:${Name}`]: CustomEvent<HudEvents[Name]> };

declare global {
  interface ElementEventMap extends HudEventMap {}
  // Document Picture-in-Picture is not in the DOM lib; a browser without it lacks the property, so the pop-out control asks `in` first
  var documentPictureInPicture: {
    requestWindow: (size: { height: number; width: number }) => Promise<PipWindow>;
  };
}

// the pop-out window the panel floats in, and what ends its listeners
type PipWindow = Window & typeof globalThis;
type Pip = { stop: AbortController; win: PipWindow };

type Link = 'local' | 'server' | 'static';

type Hud = {
  destroy: () => void;
  // where the tab's threads live: `server`, `local` (the owner's choice) or `static` (no server on the page)
  link: Link;
  page: string;
  pick: () => void;
  select: (id: string) => void;
  threads: Thread[];
};

/**
Paints the viewport `rect` of the page in `view` as a PNG data URL; the layer's default is the page painter, a test's a stub.
*/
type Shoot = (rect: Rect, scale?: number, view?: View) => Promise<string>;

type Options = {
  // the page lives in this same-origin frame and the layer in the document around it: every load of the frame is a new page for the layer, which outlives it
  frame?: HTMLIFrameElement | undefined;
  host?: Element | null;
  page?: string;
  // a hud server serves the page: the layer may link to it, and shows the toggle that goes local; without one the threads are the browser's alone
  served?: boolean;
  // milliseconds after mount before threads whose element is gone are re-anchored, so a page that draws late is not mistaken for a lost one
  settle?: number;
  shoot?: Shoot;
  threads?: Thread[];
};

type Layer = {
  actor: Actor<typeof layerMachine>;
  // the thread list last announced by `hud:threads`
  announced?: Thread[];
  box: HTMLElement;
  compose?: HTMLElement;
  cursor?: string;
  // where the press that may become a box began
  down?: { left: number; target: Element; top: number };
  editing?: { id: string; index: number };
  fields: Map<string, HTMLTextAreaElement>;
  frame: number;
  // the hollow pin of a comment being composed
  ghost?: HTMLElement;
  // the shadow root the panel is in: the layer's own, or the pip window's while it floats
  home: ShadowRoot;
  host: Element;
  // the threads already considered for re-anchoring this load
  homed: Set<string>;
  // what the page attached to the comment being composed
  inspect?: Inspect | undefined;
  page: string;
  panel: HTMLElement;
  // the paint of the box being composed, until it lands or the box closes
  pending?: Promise<string>;
  // the compose popover's picture of that box
  picture?: HTMLImageElement;
  pins: HTMLElement;
  pip?: Pip | undefined;
  placed: Map<HTMLElement, Aimed>;
  // the pop-out control's click: floats the panel, or docks it
  pop: () => void;
  // where the events go out and a page script's requests come in: the host, and a framed page's own `<hud-link>`
  ports: Set<Element>;
  // set once the page has settled
  ready: boolean;
  refresh: () => void;
  shadow: ShadowRoot;
  shoot: Shoot;
  shot?: string | undefined;
  // ends what listens to the page the layer is on, when the frame loads the next
  stop: AbortController;
  threads: Thread[];
  // the last `hud:view` sent, so only a change sends another
  view?: string;
  // the window the page is in: the layer's own, or the frame's
  window: View;
};

type Mode = 'boxing' | 'composing' | 'dragging' | 'idle' | 'marking' | 'picking' | 'pressing';
type Offset = { left: number; top: number };
type FieldOptions = {
  cancel?: () => void;
  initial?: string;
  submit: (text: string) => boolean;
};

// a press travels this many pixels before it is a drag
const dragSlop = 3;
// the compose popover's footprint, kept inside the viewport
const composeHeight = 100;
const composeWidth = 268;
// the shot's frame in the popover
const shotHeight = 124;
// a page gets this long to draw before a thread with no element is re-anchored
const settleTime = 1500;
// a pin at the far corner of its box, in percent
const whole = 100;
const editableTags = new Set(['INPUT', 'SELECT', 'TEXTAREA']);
// the theme variables the pip window's panel reads from <hud-link>
const hudVariables = [
  '--hud-accent',
  '--hud-bg',
  '--hud-danger',
  '--hud-fg',
  '--hud-font',
  '--hud-line',
  '--hud-muted',
];
// the owner's moves: the events a host sends on, whether the layer dispatched them or a page script did
const moves = [
  'anchor',
  'delete',
  'edit',
  'open',
  'read',
  'reopen',
  'reply',
  'resolve',
] as const satisfies (keyof HudEvents)[];
// the events the layer dispatched itself, which a framed page's `<hud-link>` does not pass back to the host
const told = new WeakSet<Event>();
const queued = 'open.waiting.queued';
const shotKey = 'hud:shot:compose';
const inspectKey = 'hud:inspect:compose';
const recalled: (text: string) => Inspect | null = JSON.parse;
// a status is at most this many words
const STATUS_WORDS = 4;
const parse: (text: string) => Snapshot<unknown> | null = JSON.parse;

const create = <Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  properties: Partial<HTMLElementTagNameMap[Tag]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[Tag] => {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(...children);
  return element;
};

/**
Dispatch the layer's own `type` event on `port`; false when a listener cancelled it.
*/
const tell = (port: Element, type: string, detail: unknown): boolean => {
  const event = new CustomEvent(type, { bubbles: true, cancelable: true, composed: true, detail });
  told.add(event);
  return port.dispatchEvent(event);
};

/**
Dispatch `hud:<name>` on the host, and on a framed page's own `<hud-link>`; false when either cancelled it, which is how the host says the send failed.
*/
const emit = <Name extends keyof HudEvents>(
  layer: Layer,
  name: Name,
  detail: HudEvents[Name],
): boolean => [...layer.ports].map((port) => tell(port, `hud:${name}`, detail)).every(Boolean);

/**
The windows a gesture may land in: the layer's own, and the framed page's.
*/
const views = (layer: Layer): View[] => [...new Set([globalThis, layer.window])];

const documents = (layer: Layer): Document[] => views(layer).map((view) => view.document);

const locate = (layer: Layer, selector: string): Element | undefined =>
  resolve(selector, layer.window.document);

/**
Ask the page what it knows of `target` at `point`: a `hud:context` on the element, whose listeners `attach` state, merged; nothing when none does.
*/
const gather = (target: Element, point: Point, rect?: Rect): Inspect | undefined => {
  const state: Inspect = {};
  target.dispatchEvent(
    new CustomEvent<HudEvents['context']>('hud:context', {
      bubbles: true,
      composed: true,
      detail: {
        attach: (next: Inspect): void => {
          Object.assign(state, next);
        },
        point,
        ...(rect && { rect }),
      },
    }),
  );
  return Object.keys(state).length > 0 ? state : undefined;
};

/**
The client point at `x`, `y` percent of `element`'s box.
*/
const pointAt = (element: Element, { x, y }: Point): Point => {
  const { height, left, top, width } = element.getBoundingClientRect();
  return { x: left + (width * x) / whole, y: top + (height * y) / whole };
};

/**
The comment being aimed at `target` asks the page for its state, kept in the tab with the draft; a state too big for the tab's storage rides this load only.
*/
const aimAt = (
  layer: Layer,
  target: Element,
  { point, rect }: Omit<HudEvents['context'], 'attach'>,
): void => {
  const state = gather(target, point, rect);
  layer.inspect = state;
  sessionStorage.removeItem(inspectKey);
  if (state) {
    try {
      sessionStorage.setItem(inspectKey, JSON.stringify(state));
    } catch {
      // too big for the tab: the draft goes on without it after a reload
    }
  }
};

/**
The state the tab kept with the draft, for a comment sent after a reload.
*/
const kept = (layer: Layer): Inspect | undefined =>
  layer.inspect ?? recalled(sessionStorage.getItem(inspectKey) ?? 'null') ?? undefined;

const moveTo = (element: HTMLElement, left: number, top: number): void => {
  Object.assign(element.style, { left: `${left}px`, top: `${top}px` });
};

const origin = (layer: Layer): Offset => placeOf(layer.pins, { x: 0, y: 0 });

/**
By shape, not `instanceof`: a node of the pip window belongs to another realm, whose `Element` is not this one's.
*/
const isElement = (target: unknown): target is Element =>
  Reflect.get(new Object(target), 'nodeType') === 1;
const isHTML = (target: unknown): target is HTMLElement =>
  isElement(target) && 'isContentEditable' in target;
const isEditable = (target: EventTarget | undefined): boolean =>
  isHTML(target) && (target.isContentEditable || editableTags.has(target.tagName));

// ─── the tab's machines: restored from sessionStorage, saved on every move ───────────────────────
const recall = (key: string): Snapshot<unknown> | undefined =>
  parse(sessionStorage.getItem(key) ?? 'null') ?? undefined;

/**
An actor made by `make`, from the snapshot kept under `key` when there is a usable one.
*/
const revive = <Made>(make: (snapshot?: Snapshot<unknown>) => Made, key: string): Made => {
  try {
    return make(recall(key));
  } catch {
    return make();
  }
};

const inMode = (layer: Layer, ...modes: Mode[]): boolean =>
  modes.some((pointer) => layer.actor.getSnapshot().matches({ pointer }));

const selected = (layer: Layer): string | undefined => layer.actor.getSnapshot().context.selected;

/**
The draft of the box `key`: the machine's snapshot and the words, both in sessionStorage, so a reload keeps them.
*/
const step = (key: string, type: 'ack' | 'fail' | 'send' | 'type'): void => {
  const actor = revive((snapshot) => createActor(draftMachine, { snapshot }), `hud:draft:${key}`);
  actor.start();
  actor.send({ type });
  sessionStorage.setItem(`hud:draft:${key}`, JSON.stringify(actor.getPersistedSnapshot()));
  actor.stop();
};

const wipe = (key: string): void => {
  for (const kind of ['draft', 'inspect', 'shot', 'text']) {
    sessionStorage.removeItem(`hud:${kind}:${key}`);
  }
};

const acknowledge = (key: string, area: HTMLTextAreaElement, sent: boolean): void => {
  step(key, sent ? 'ack' : 'fail');
  area.dataset['failed'] = String(!sent);
  if (!sent) {
    return;
  }

  area.value = '';
  wipe(key);
};

const deliver = (key: string, area: HTMLTextAreaElement, submit: FieldOptions['submit']): void => {
  const text = area.value.trim();
  if (text === '') {
    return;
  }
  step(key, 'send');
  acknowledge(key, area, submit(text));
};

/**
A comment box kept in the tab: each keystroke is saved, never sent; Enter sends the words and `submit` says whether
they went. A failed send keeps them.
*/
const field = (
  key: string,
  placeholder: string,
  { cancel, initial = '', submit }: FieldOptions,
): HTMLTextAreaElement => {
  const area = create('textarea', {
    placeholder,
    rows: 2,
    value: sessionStorage.getItem(`hud:text:${key}`) ?? initial,
  });
  area.addEventListener('input', () => {
    step(key, 'type');
    sessionStorage.setItem(`hud:text:${key}`, area.value);
    area.dataset['failed'] = 'false';
  });
  area.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      cancel?.();
    }
    if (event.key !== 'Enter' || event.shiftKey) {
      return;
    }

    event.preventDefault();
    deliver(key, area, submit);
  });
  return area;
};

// a pin labelled by its outline glyph, no web font involved
const pinButton = (label: string): HTMLButtonElement => {
  const button = create('button', {}, glyph(label));
  button.setAttribute('aria-label', label);
  return button;
};

/**
The dashed box of a box thread, drawn from the pin, which sits at its far corner.
*/
const boxFrame = (): HTMLElement => {
  const frame = create('span');
  frame.dataset['frame'] = 'true';
  return frame;
};

/**
Whether `node` or a box above it clips the document point `at` away — a frame scrolled past the anchor.
*/
const clipped = (node: Element | null | undefined, at: ReturnType<typeof placeOf>): boolean => {
  if (!node) {
    return false;
  }
  const start = placeOf(node, { x: 0, y: 0 });
  const end = placeOf(node, { x: whole, y: whole });
  const { overflowX, overflowY } = getComputedStyle(node);
  return (
    (!/^(?:visible)*$/u.test(overflowX + overflowY) &&
      (at.left < start.left || at.left > end.left || at.top < start.top || at.top > end.top)) ||
    clipped(node.parentElement, at)
  );
};

/**
The pin of a point is the point, the pin of a box its far corner.
*/
const corner = ({ height = 0, width = 0, x, y }: Aimed): Pin => ({ x: x + width, y: y + height });

const placePin = (
  [pin, anchor]: [HTMLElement, Aimed],
  { left, top }: Offset,
  page: Document,
): void => {
  const element = resolve(anchor.selector, page);
  const at = element && visible(element) ? placeOf(element, corner(anchor)) : undefined;
  pin.hidden = !at || clipped(element, at);
  if (!element || !at || pin.hidden) {
    return;
  }
  // whole pixels, so the glyph's box lands on the device grid
  moveTo(pin, Math.round(at.left - left), Math.round(at.top - top));
  const start = placeOf(element, anchor);
  Object.assign(pin.querySelector<HTMLElement>(':scope > [data-frame]')?.style ?? {}, {
    height: `${at.top - start.top}px`,
    width: `${at.left - start.left}px`,
  });
};

const pixels = (length: string): number => Number(length.replace('px', ''));

/**
The compose popover sits at its hollow pin, kept inside the viewport.
*/
const follow = ({ compose, ghost, shot }: Layer): void => {
  if (compose && ghost?.hidden === false) {
    moveTo(
      compose,
      Math.min(pixels(ghost.style.left), innerWidth - composeWidth),
      Math.min(
        pixels(ghost.style.top),
        innerHeight - composeHeight - (shot === undefined ? 0 : shotHeight),
      ),
    );
  }
};

const place = (layer: Layer): void => {
  const offset = origin(layer);
  for (const entry of layer.placed) {
    placePin(entry, offset, layer.window.document);
  }
  follow(layer);
};

const drag = (layer: Layer, down: PointerEvent, [pin, thread]: [HTMLElement, Thread]): void => {
  const controller = new AbortController();
  const { signal } = controller;
  let hasMoved = false;
  const move = (event: PointerEvent): void => {
    const travel = Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY);
    if (!hasMoved && travel > dragSlop) {
      hasMoved = true;
      layer.actor.send({ type: 'move' });
    }
    pin.dataset['drag'] = String(hasMoved);
    const { left, top } = origin(layer);
    moveTo(pin, event.clientX + scrollX - left, event.clientY + scrollY - top);
  };
  const drop = (event: PointerEvent): void => {
    const target = hasMoved
      ? layer.window.document.elementFromPoint(event.clientX, event.clientY)
      : undefined;
    controller.abort();
    layer.actor.send({ type: 'release' });
    pin.dataset['drag'] = 'false';
    if (target && !layer.host.contains(target)) {
      emit(layer, 'anchor', {
        id: thread.id,
        inspect: gather(target, { x: event.clientX, y: event.clientY }),
        selector: selectorFor(target),
        ...pinOf(target, event.clientX, event.clientY),
      });
    }
    place(layer);
  };
  // a framed page hears the pointer once it leaves the pin
  for (const page of documents(layer)) {
    page.addEventListener('pointermove', move, { signal });
    page.addEventListener('pointerup', drop, { signal });
  }
};

const unread = (thread: Thread): boolean => thread.state === 'open.yours.unread';

const marked = <Marked extends HTMLElement>(
  layer: Layer,
  element: Marked,
  thread: Thread,
): Marked => {
  Object.assign(element.dataset, {
    id: thread.id,
    on: String(thread.id === selected(layer)),
    status: thread.status,
    unread: String(unread(thread)),
  });
  return element;
};

/**
A message being edited: the same kind of box, holding its words, that sends `hud:edit`.
*/
const editor = (layer: Layer, thread: Thread, [message, index]: [Message, number]): HTMLElement => {
  const key = `edit:${thread.id}:${index}`;
  const finish = (): void => {
    layer.editing = undefined;
    layer.fields.delete(key);
    layer.refresh();
  };
  const area =
    layer.fields.get(key) ??
    field(key, 'edit', {
      cancel: () => {
        wipe(key);
        finish();
      },
      initial: message.text,
      submit: (text) => {
        const sent = emit(layer, 'edit', { id: thread.id, index, text });
        if (sent) {
          finish();
        }
        return sent;
      },
    });
  layer.fields.set(key, area);
  return create('p', {}, area);
};

/**
Send the layer an event, then draw what it changed.
*/
const touch = (layer: Layer, event: Parameters<Layer['actor']['send']>[0]): void => {
  layer.actor.send(event);
  layer.refresh();
};

const day = 86_400_000;
const hour = 3_600_000;
const minute = 60_000;
const timeUnits: [string, number][] = [
  ['d', day],
  ['h', hour],
  ['m', minute],
];

/**
How long ago `at` was, in its largest whole unit: `5d`, `3h`, `2m`, else `now`.
*/
const ago = (at: string): string => {
  const elapsed = Date.now() - Date.parse(at);
  const found = timeUnits.find(([, size]) => elapsed >= size);
  return found ? `${Math.floor(elapsed / found[1])}${found[0]}` : 'now';
};

/**
A button drawn as an icon, named for the tooltip and assistive tech.
*/
const iconButton = (
  name: string,
  image: SVGSVGElement,
  onclick: (event: Event) => void,
): HTMLButtonElement => {
  const button = create('button', { onclick, title: name }, image);
  button.setAttribute('aria-label', name);
  return button;
};

const actionItem = (name: string, image: SVGSVGElement, onclick: () => void): HTMLButtonElement => {
  const item = create('button', { onclick }, image, create('span', { textContent: name }));
  item.setAttribute('role', 'menuitem');
  return item;
};

/**
The ··· of one message and, while the machine holds its menu open, the popover under it: Edit on the user's own words, and on the first message Delete thread.
*/
const actionsPopover = (
  layer: Layer,
  thread: Thread,
  [message, index]: [Message, number],
): HTMLElement => {
  const remove = actionItem('Delete thread', trash(), () => {
    emit(layer, 'delete', { id: thread.id });
    touch(layer, { type: 'actions.close' });
  });
  remove.dataset['danger'] = 'true';
  const popover = create(
    'div',
    {
      onclick: (event) => {
        event.stopPropagation();
      },
    },
    ...(message.author === 'user'
      ? [
          actionItem('Edit', pencil(), () => {
            layer.editing = { id: thread.id, index };
            touch(layer, { type: 'actions.close' });
          }),
        ]
      : []),
    ...(index === 0 ? [remove] : []),
  );
  popover.setAttribute('role', 'menu');
  return popover;
};

const actionsMenu = (layer: Layer, thread: Thread, entry: [Message, number]): HTMLElement => {
  const snapshot = layer.actor.getSnapshot();
  const [, index] = entry;
  const open = snapshot.matches({ actions: 'open' }) && snapshot.context.menuFor === index;
  const button = iconButton('more', more(), (event) => {
    event.stopPropagation();
    touch(layer, { index, type: 'actions.toggle' });
  });
  button.dataset['focus'] = `actions.${index}`;
  button.setAttribute('aria-expanded', String(open));
  button.setAttribute('aria-haspopup', 'menu');
  const wrapper = create(
    'div',
    {},
    button,
    ...(open ? [actionsPopover(layer, thread, entry)] : []),
  );
  wrapper.dataset['menu'] = 'actions';
  return wrapper;
};

/**
The first message's resolve toggle: Resolve on an open thread, Reopen on a resolved one.
*/
const resolveButton = (layer: Layer, { id, status }: Thread): HTMLButtonElement => {
  const reopen = status === 'resolved';
  return iconButton(reopen ? 'Reopen' : 'Resolve', check(), () => {
    emit(layer, reopen ? 'reopen' : 'resolve', { id });
  });
};

/**
A message's header row: its author, how long ago, and on the thread being viewed its tools: the first message's resolve, ··· and ×, a reply's ··· when it is the user's own.
*/
const header = (layer: Layer, thread: Thread, entry: [Message, number]): HTMLElement => {
  const [message, index] = entry;
  const close = create('button', { textContent: '×', title: 'close' });
  close.dataset['id'] = '';
  const tools =
    thread.id !== selected(layer) || (index > 0 && message.author !== 'user')
      ? []
      : [
          ...(index === 0 ? [resolveButton(layer, thread)] : []),
          actionsMenu(layer, thread, entry),
          ...(index === 0 ? [close] : []),
        ];
  return create(
    'div',
    {},
    create('b', { textContent: message.author }),
    create('time', { textContent: ago(message.at), title: message.at }),
    ...tools,
  );
};

/**
A message: its header row over its words, a user's with its receipt (`queued` until the agent reads it) or, while its menu's Edit has it open, its box.
*/
const renderMessage = (
  layer: Layer,
  thread: Thread,
  [message, index]: [Message, number],
): HTMLElement => {
  const mine = message.author === 'user';
  const latest = index === thread.messages.findLastIndex(({ author }) => author === 'user');
  const receipt = thread.state === queued ? 'queued' : 'read';
  const body =
    layer.editing?.id === thread.id && layer.editing.index === index
      ? editor(layer, thread, [message, index])
      : create(
          'p',
          {},
          message.text,
          ...(message.edited === undefined
            ? []
            : [create('small', { textContent: 'edited', title: message.edited })]),
          ...(mine && latest ? [create('small', { textContent: receipt })] : []),
        );
  return create('article', {}, header(layer, thread, [message, index]), body);
};

/**
A box thread's screenshot, fitted to the panel; a click does nothing, the browser's own image menu opens it full size.
*/
const shotOf = ({ shot }: Thread): HTMLElement[] =>
  shot === undefined ? [] : [create('img', { alt: 'screenshot of the box', src: shot })];

/**
The agent's status: a spinner and at most four words of `text`, all of it in the tooltip.
*/
const statusLine = (text: string): HTMLParagraphElement =>
  create(
    'p',
    { title: text },
    spinner(),
    `agent · ${text.trim().split(/\s+/u).slice(0, STATUS_WORDS).join(' ')}…`,
  );

const renderThread = (layer: Layer, thread: Thread, label: string): HTMLElement => {
  const key = `reply:${thread.id}`;
  const reply =
    layer.fields.get(key) ??
    field(key, 'reply', { submit: (text) => emit(layer, 'reply', { id: thread.id, text }) });
  layer.fields.set(key, reply);
  const messages = thread.messages.map((message, index) =>
    renderMessage(layer, thread, [message, index]),
  );
  const status = thread.state === 'open.status' ? [statusLine(thread.activity ?? 'on it')] : [];
  return marked(
    layer,
    create(
      'section',
      {},
      create('header', { textContent: label }),
      ...shotOf(thread),
      ...messages,
      ...status,
      ...(thread.status === 'open' ? [create('div', {}, reply)] : []),
    ),
    thread,
  );
};

/**
The panel's filter as the machine holds it, in the words of `hud:view`.
*/
const viewOf = (layer: Layer): HudEvents['view'] => {
  const snapshot = layer.actor.getSnapshot();
  return {
    resolved: snapshot.matches({ resolved: 'shown' }) ? 'shown' : 'hidden',
    scope: snapshot.matches({ scope: 'all' }) ? 'all' : 'page',
  };
};

const isOpen = ({ status }: Thread): boolean => status === 'open';

/**
The threads the filter lets through, this page's first, each page's open ones before its resolved; a thread's number counts its own page's open ones.
*/
const order = (layer: Layer): { label: (thread: Thread) => string; ordered: Thread[] } => {
  const { resolved, scope } = viewOf(layer);
  const away = ({ page }: Thread): number => Number(page !== layer.page);
  return {
    label: (thread) =>
      isOpen(thread)
        ? String(
            layer.threads
              .filter((other) => other.page === thread.page && isOpen(other))
              .indexOf(thread) + 1,
          )
        : '✓',
    ordered: layer.threads
      .filter(
        (thread) => (resolved === 'shown' || isOpen(thread)) && (scope === 'all' || !away(thread)),
      )
      .toSorted(
        (left, right) =>
          away(left) - away(right) ||
          left.page.localeCompare(right.page) ||
          Number(!isOpen(left)) - Number(!isOpen(right)),
      ),
  };
};

/**
A selected thread the filter now hides closes its view and leaves the list; one not loaded yet stays selected.
*/
const dropHidden = (layer: Layer, ordered: Thread[]): void => {
  const id = selected(layer);
  if (
    layer.threads.some((thread) => thread.id === id) &&
    ordered.every((thread) => thread.id !== id)
  ) {
    layer.actor.send({ type: 'deselect' });
  }
};

const menuItem = (layer: Layer, scope: 'all' | 'page', text: string): HTMLElement => {
  const on = viewOf(layer).scope === scope;
  const item = create(
    'button',
    {
      onclick: () => {
        touch(layer, { type: `scope.${scope}` });
      },
    },
    create('span', { textContent: text }),
    create('span', { textContent: on ? '✓' : '' }),
  );
  item.dataset['focus'] = `scope.${scope}`;
  item.setAttribute('aria-checked', String(on));
  item.setAttribute('role', 'menuitemradio');
  return item;
};

const resolvedItem = (layer: Layer): HTMLElement => {
  const tick = create('input', {
    checked: viewOf(layer).resolved === 'shown',
    onchange: () => {
      touch(layer, { type: 'resolved.toggle' });
    },
    type: 'checkbox',
  });
  tick.dataset['focus'] = 'resolved.toggle';
  return create('label', {}, tick, 'Show resolved');
};

const popover = (layer: Layer): HTMLElement => {
  const menu = create(
    'div',
    { id: 'menu' },
    menuItem(layer, 'page', 'This page'),
    menuItem(layer, 'all', 'All pages'),
    create('hr'),
    resolvedItem(layer),
  );
  menu.setAttribute('role', 'menu');
  return menu;
};

/**
The filter icon, and under it, while the machine's menu is open, the scope to pick and the resolved checkbox.
*/
const filterMenu = (layer: Layer): HTMLElement => {
  const open = layer.actor.getSnapshot().matches({ menu: 'open' });
  const button = create(
    'button',
    {
      onclick: () => {
        touch(layer, { type: 'menu.toggle' });
      },
    },
    funnel(),
  );
  button.dataset['focus'] = 'menu.toggle';
  button.setAttribute('aria-expanded', String(open));
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-label', 'filter');
  return create('div', { id: 'filter' }, button, ...(open ? [popover(layer)] : []));
};

/**
The pop-out control, drawn only where the browser has Document Picture-in-Picture: it floats the panel, or docks it back.
*/
const floatButton = (layer: Layer): HTMLElement[] => {
  if (!('documentPictureInPicture' in globalThis)) {
    return [];
  }
  const label = layer.actor.getSnapshot().matches({ panel: 'pip' }) ? 'dock' : 'pop out';
  const button = create(
    'button',
    {
      onclick: () => {
        layer.pop();
      },
      title: layer.actor.getSnapshot().matches({ panel: 'parked' })
        ? 'click anywhere to pop back out'
        : label,
    },
    label === 'dock' ? dock() : pop(),
  );
  button.dataset['focus'] = 'pip.toggle';
  button.setAttribute('aria-label', label);
  return [create('div', { id: 'pip' }, button)];
};

/**
Where the tab's threads live, from the layer machine's `link` region.
*/
const linkOf = (layer: Layer): Link => {
  const snapshot = layer.actor.getSnapshot();
  if (snapshot.matches({ link: 'static' })) {
    return 'static';
  }
  return snapshot.matches({ link: 'local' }) ? 'local' : 'server';
};

/**
The link toggle, drawn only where a server serves the page: pressed while local only, nothing sent to the server or taken from it.
*/
const linkButton = (layer: Layer): HTMLElement[] => {
  const link = linkOf(layer);
  if (link === 'static') {
    return [];
  }
  const local = link === 'local';
  const button = create(
    'button',
    {
      onclick: () => {
        touch(layer, { type: 'link.toggle' });
      },
      title: local ? 'local only: click to reconnect' : 'connected: click to go local only',
    },
    local ? unlinked() : linked(),
  );
  button.dataset['focus'] = 'link.toggle';
  button.setAttribute('aria-label', local ? 'local only' : 'connected');
  button.setAttribute('aria-pressed', String(local));
  return [create('div', { id: 'link' }, button)];
};

const renderPanel = (layer: Layer, { label, ordered }: ReturnType<typeof order>): void => {
  const close = create('button', { textContent: '×', title: 'close' });
  close.dataset['id'] = '';
  const all = viewOf(layer).scope === 'all';
  layer.panel.hidden = layer.actor.getSnapshot().matches({ panel: 'closed' });
  layer.panel.replaceChildren(
    create(
      'header',
      {},
      create('span', { textContent: all ? 'All pages' : 'This page' }),
      filterMenu(layer),
      ...linkButton(layer),
      ...floatButton(layer),
      close,
    ),
    ...ordered.map((thread) =>
      renderThread(
        layer,
        thread,
        `${all ? `${thread.page} · ` : ''}${label(thread)} ${thread.status}${unread(thread) ? ' · unread' : ''}`,
      ),
    ),
  );
};

/**
A pin that, while the layer is idle, can be dragged to another element; a posted box thread's pin draws no box.
*/
const makePin = (layer: Layer, thread: Thread, label: string): HTMLElement => {
  const button = pinButton(label);
  button.addEventListener('pointerdown', (event) => {
    if (!inMode(layer, 'idle')) {
      return;
    }

    layer.actor.send({ type: 'press' });
    drag(layer, event, [button, thread]);
  });
  return marked(layer, button, thread);
};

/**
Showing an unread answer reads it.
*/
const readShown = (layer: Layer): void => {
  const shown = layer.threads.find(({ id }) => id === selected(layer));
  if (shown !== undefined && unread(shown) && layer.panel.hidden === false) {
    emit(layer, 'read', { id: shown.id });
  }
};

/**
Every thread's pin, and the hollow pin of a comment still being composed.
*/
const pinsOf = (layer: Layer, sorted: ReturnType<typeof order>): [HTMLElement, Aimed][] => {
  const { aim } = layer.actor.getSnapshot().context;
  const entries: [HTMLElement, Aimed][] = sorted.ordered
    .filter(({ page }) => page === layer.page)
    .map((thread) => [makePin(layer, thread, sorted.label(thread)), thread]);
  const { ghost } = layer;
  return aim !== undefined && ghost !== undefined ? [...entries, [ghost, aim]] : entries;
};

/**
A thread of this page whose selector resolves to nothing is pinned, once, to the live element its `context` names, at the same place on it; `hud:anchor` tells the host.
*/
const rehome = (layer: Layer): void => {
  const lost = layer.threads.filter(
    (thread) =>
      layer.ready &&
      thread.page === layer.page &&
      !layer.homed.has(thread.id) &&
      !locate(layer, thread.selector),
  );
  for (const { context, height, id, width, x, y } of lost) {
    layer.homed.add(id);
    const target = context === undefined ? undefined : nearest(context, layer.window.document);
    if (target) {
      emit(layer, 'anchor', {
        ...(width !== undefined && { height, width }),
        id,
        inspect: gather(target, pointAt(target, { x, y })),
        selector: selectorFor(target),
        x,
        y,
      });
    }
  }
};

const settled = (layer: Layer): void => {
  place(layer);
  readShown(layer);
};

/**
Say the thread list when it is not the one last said.
*/
const announce = (layer: Layer): void => {
  if (layer.threads === layer.announced) {
    return;
  }
  layer.announced = layer.threads;
  emit(layer, 'threads', { threads: layer.threads });
};

const render = (layer: Layer): void => {
  announce(layer);
  rehome(layer);
  const { activeElement } = layer.home;
  const sorted = order(layer);
  dropHidden(layer, sorted.ordered);
  layer.placed = new Map(pinsOf(layer, sorted));
  layer.pins.replaceChildren(...layer.placed.keys());
  renderPanel(layer, sorted);
  if (isHTML(activeElement)) {
    // a control redrawn under focus is found again by its key
    (
      layer.home.querySelector<HTMLElement>(
        `[data-focus="${CSS.escape(activeElement.dataset['focus'] ?? '')}"]`,
      ) ?? activeElement
    ).focus();
  }
  settled(layer);
};

const select = (layer: Layer, id: string): void => {
  layer.actor.send(id ? { id, type: 'select' } : { type: 'close' });
  render(layer);
  const target = layer.threads.find((thread) => thread.id === id);
  if (target && target.page !== layer.page) {
    // the tab's snapshot already holds the selection: the next page restores it
    layer.window.location.assign(target.page);
    return;
  }
  // the anchor, not the pin: pins sit in a fixed layer, and the anchor may sit in a scrolled frame
  locate(layer, target?.selector ?? '')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
};

/**
Select `id` and say so; an empty id closes the panel and says nothing.
*/
const show = (layer: Layer, id: string): void => {
  select(layer, id);
  if (id) {
    emit(layer, 'select', { id });
  }
};

/**
`found` after an agent's move through the thread machine, as the server applies it; undefined when the machine does not take it.
*/
const advance = (found: Thread, { text = '', type }: HudEvents['agent']): Thread | undefined => {
  const event: ThreadEvent =
    type === 'status'
      ? { text, type: 'agent.status' }
      : { type: type === 'delete' ? 'delete' : `agent.${type}` };
  const snapshot = threadMachine.resolveState({
    context: { ...found },
    value: nest(found.state.split('.')),
  });
  if (!snapshot.can(event)) {
    return undefined;
  }
  const [{ context, value }] = transition(threadMachine, snapshot, event);
  const state = dotted(value);
  const now = new Date();
  const said = { at: now.toISOString(), author: 'agent' as const, text };
  return {
    ...found,
    ...context,
    messages: type === 'reply' ? [...found.messages, said] : found.messages,
    state,
    status: state === 'resolved' ? 'resolved' : 'open',
  };
};

/**
An agent's move on a thread of this layer; false when the thread is not here or the machine does not take the move.
*/
const act = (layer: Layer, detail: HudEvents['agent']): boolean => {
  const found = layer.threads.find(({ id }) => id === detail.id);
  const next = found && advance(found, detail);
  if (!found || !next) {
    return false;
  }
  layer.threads = layer.threads.flatMap((candidate) => {
    if (candidate !== found) {
      return [candidate];
    }
    return next.state === 'deleted' ? [] : [next];
  });
  render(layer);
  return true;
};

const onSelect = (layer: Layer, { target }: Event): void => {
  const id = isElement(target)
    ? target.closest<HTMLElement>('[data-id]')?.dataset['id']
    : undefined;
  if (id === undefined) {
    return;
  }
  show(layer, id);
};

const pick = (layer: Layer): void => {
  if (!inMode(layer, 'picking')) {
    layer.actor.send({ type: 'pick' });
  }
};

/**
A page script's `hud:compose`: the open thread of this page already on `target` is shown; with none, a point comment is aimed at it, `x` and `y` percent of its box (the middle by default), as a click while picking would. A target inside the layer or off the page is ignored.
*/
const composeAt = (
  layer: Layer,
  { target, x = whole / 2, y = whole / 2 }: HudEvents['compose'],
): void => {
  if (!target.isConnected || layer.host.contains(target) || !inMode(layer, 'idle', 'picking')) {
    return;
  }
  const held = layer.threads.find(
    (thread) =>
      thread.status === 'open' &&
      thread.page === layer.page &&
      locate(layer, thread.selector) === target,
  );
  if (held) {
    show(layer, held.id);
    return;
  }
  pick(layer);
  layer.actor.send({ type: 'press' });
  aimAt(layer, target, { point: pointAt(target, { x, y }) });
  layer.actor.send({ aim: { selector: selectorFor(target), x, y }, type: 'release' });
};

const pickable = (layer: Layer, event: Event): Element | undefined => {
  const { target } = event;
  const inside = event.composedPath().includes(layer.host);
  return !inside && isElement(target) && inMode(layer, 'picking', 'marking') ? target : undefined;
};

/**
Escape ends what is nearest: the picker, else an open menu, else the panel.
*/
const dismiss = (layer: Layer, target: EventTarget | undefined): void => {
  const snapshot = layer.actor.getSnapshot();
  const focus = snapshot.matches({ menu: 'open' })
    ? 'menu.toggle'
    : `actions.${snapshot.context.menuFor}`;
  if (inMode(layer, 'picking')) {
    layer.actor.send({ type: 'cancel' });
  } else if (snapshot.matches({ menu: 'open' }) || snapshot.matches({ actions: 'open' })) {
    touch(layer, { type: focus === 'menu.toggle' ? 'menu.close' : 'actions.close' });
    layer.home.querySelector<HTMLElement>(`[data-focus="${CSS.escape(focus)}"]`)?.focus();
  } else if (
    inMode(layer, 'idle') &&
    !snapshot.matches({ panel: 'closed' }) &&
    !isEditable(target)
  ) {
    select(layer, '');
  }
};

const onKey = (layer: Layer, event: KeyboardEvent): void => {
  const [target] = event.composedPath();
  if (event.key === 'Escape') {
    dismiss(layer, target);
    return;
  }
  if (
    event.key !== 'c' ||
    event.repeat ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    isEditable(target)
  ) {
    return;
  }
  layer.actor.send({ type: inMode(layer, 'picking') ? 'cancel' : 'pick' });
};

const outline = (layer: Layer, { bottom, left, right, top }: Span): void => {
  moveTo(layer.box, left, top);
  Object.assign(layer.box.style, { height: `${bottom - top}px`, width: `${right - left}px` });
};

/**
The rectangle a press at `down` has dragged out to `event`.
*/
const spanOf = ({ left, top }: Offset, event: PointerEvent): Span => ({
  bottom: Math.max(top, event.clientY),
  left: Math.min(left, event.clientX),
  right: Math.max(left, event.clientX),
  top: Math.min(top, event.clientY),
});

/**
A press aiming a comment is the layer's alone: the page under it, a draggable chart say, never sees it.
*/
const claim = (layer: Layer, event: PointerEvent): void => {
  if (!inMode(layer, 'boxing', 'marking')) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();
};

/**
The outline follows the pointer: the element under it while picking, the dragged rectangle once past the slop.
*/
const onHover = (layer: Layer, event: PointerEvent): void => {
  claim(layer, event);
  const { down } = layer;
  if (
    down &&
    inMode(layer, 'marking') &&
    Math.hypot(event.clientX - down.left, event.clientY - down.top) > dragSlop
  ) {
    layer.actor.send({ type: 'move' });
  }
  const target = pickable(layer, event);
  const span =
    down && inMode(layer, 'boxing') ? spanOf(down, event) : target?.getBoundingClientRect();
  layer.box.hidden = span === undefined;
  if (span !== undefined) {
    outline(layer, span);
  }
};

/**
A press outside an empty compose box dismisses it; one holding words stays, so a stray click loses nothing.
*/
const leave = (layer: Layer, event: PointerEvent): void => {
  const { compose } = layer;
  if (
    compose &&
    !event.composedPath().includes(compose) &&
    (compose.querySelector('textarea')?.value.trim() ?? '') === ''
  ) {
    layer.actor.send({ type: 'cancel' });
  }
};

const onPress = (layer: Layer, event: PointerEvent): void => {
  leave(layer, event);
  const target = inMode(layer, 'picking') ? pickable(layer, event) : undefined;
  if (!target) {
    return;
  }
  layer.down = { left: event.clientX, target, top: event.clientY };
  layer.actor.send({ type: 'press' });
  claim(layer, event);
};

/**
Show `url` in the compose popover, or hide the picture without one.
*/
const display = (layer: Layer, url: string | undefined): void => {
  layer.shot = url;
  if (layer.picture) {
    layer.picture.hidden = url === undefined;
    layer.picture.src = url ?? '';
  }
  place(layer);
};

/**
A landed paint: shown, and kept in the tab with the draft; one too big for the tab's storage is dropped there.
*/
const keep = (layer: Layer, url: string): void => {
  display(layer, url);
  try {
    sessionStorage.setItem(shotKey, url);
  } catch {
    // too big for the tab: the draft goes on without it after a reload
  }
};

/**
A paint's picture, or nothing when it failed: a failed paint leaves the comment without a shot.
*/
const landed = async (pending: Promise<string>): Promise<string | undefined> => {
  try {
    return await pending;
  } catch {
    return undefined;
  }
};

/**
Paint the dragged `span` now, as the page looks as the button lets go; its picture joins the compose box when it lands.
*/
const capture = async (layer: Layer, rect: Rect): Promise<void> => {
  const pending = layer.shoot(rect, undefined, layer.window);
  layer.pending = pending;
  const url = await landed(pending);
  if (url !== undefined && layer.pending === pending) {
    keep(layer, url);
  }
};

/**
The click that follows a release is swallowed, once.
*/
const swallowClick = (page: Document): void => {
  const swallow = new AbortController();
  page.addEventListener(
    'click',
    (click) => {
      click.preventDefault();
      click.stopPropagation();
    },
    { capture: true, once: true, signal: swallow.signal },
  );
  setTimeout(() => {
    swallow.abort();
  }, 0);
};

/**
The release of a drag draws a box on the smallest element that holds it; the click after it is no pick.
*/
const onRelease = (layer: Layer, event: PointerEvent): void => {
  claim(layer, event);
  if (!layer.down || !inMode(layer, 'boxing')) {
    return;
  }
  const span = spanOf(layer.down, event);
  const holder = holding(layer.down.target, span);
  swallowClick(layer.window.document);
  const rect = {
    height: span.bottom - span.top,
    left: span.left,
    top: span.top,
    width: span.right - span.left,
  };
  void capture(layer, rect);
  aimAt(layer, holder, { point: { x: event.clientX, y: event.clientY }, rect });
  layer.actor.send({
    aim: { selector: selectorFor(holder), ...boxOf(holder, span) },
    type: 'release',
  });
};

const onPick = (layer: Layer, event: MouseEvent): void => {
  const target = pickable(layer, event);
  if (!target) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  if (inMode(layer, 'picking')) {
    layer.actor.send({ type: 'press' });
  }
  aimAt(layer, target, { point: { x: event.clientX, y: event.clientY } });
  layer.actor.send({
    aim: { selector: selectorFor(target), ...pinOf(target, event.clientX, event.clientY) },
    type: 'release',
  });
};

/**
A hollow pin numbered as the next open thread, and the box it closes, standing in until render replaces it.
*/
const drafted = (layer: Layer, aim: Aimed): HTMLElement => {
  const hollow = pinButton(String(layer.pins.querySelectorAll('[data-status="open"]').length + 1));
  hollow.dataset['draft'] = 'true';
  if (aim.width !== undefined) {
    hollow.append(boxFrame());
  }
  layer.placed.set(hollow, aim);
  layer.pins.append(hollow);
  place(layer);
  return hollow;
};

/**
The compose popover's picture of its box: the shot the tab kept with the draft, else hidden until one lands.
*/
const pictureOf = (layer: Layer): HTMLImageElement => {
  const picture = create('img', { alt: 'screenshot of the box' });
  layer.picture = picture;
  display(layer, sessionStorage.getItem(shotKey) ?? undefined);
  return picture;
};

const openCompose = (layer: Layer, aim: Aimed): void => {
  layer.ghost = drafted(layer, aim);
  const compose = create('div', { id: 'compose' });
  layer.compose = compose;
  const area = field('compose', 'comment', {
    cancel: () => {
      layer.actor.send({ type: 'cancel' });
    },
    submit: (text) => {
      const sent = emit(layer, 'open', { ...aim, inspect: kept(layer), shot: layer.shot, text });
      if (sent) {
        // the pin stays until the thread arrives and render replaces it
        layer.ghost = undefined;
        layer.actor.send({ type: 'send' });
      }
      return sent;
    },
  });
  compose.append(
    pictureOf(layer),
    area,
    create('small', { textContent: 'enter to send · esc to cancel' }),
  );
  moveTo(compose, 0, 0);
  layer.shadow.append(compose);
  place(layer);
  area.focus();
};

const cross = (layer: Layer): void => {
  const { style } = layer.window.document.documentElement;
  layer.cursor ??= style.cursor;
  Object.assign(style, { cursor: 'crosshair', userSelect: 'none' });
};

/**
Give the page its own cursor back, and hide the outline.
*/
const uncross = (layer: Layer): void => {
  if (layer.cursor === undefined) {
    return;
  }
  Object.assign(layer.window.document.documentElement.style, {
    cursor: layer.cursor,
    userSelect: '',
  });
  layer.cursor = undefined;
  layer.box.hidden = true;
};

const closeCompose = (layer: Layer): void => {
  layer.compose?.remove();
  layer.ghost?.remove();
  Object.assign(layer, {
    compose: undefined,
    ghost: undefined,
    inspect: undefined,
    pending: undefined,
    picture: undefined,
    shot: undefined,
  });
  wipe('compose');
};

/**
Bring the page to the layer machine's state: the crosshair while aiming, the compose box while composing.
*/
const sync = (layer: Layer): void => {
  const { aim } = layer.actor.getSnapshot().context;
  (inMode(layer, 'boxing', 'marking', 'picking') ? cross : uncross)(layer);
  if (!inMode(layer, 'composing')) {
    if (layer.compose) {
      closeCompose(layer);
    }
  } else if (aim && !layer.compose) {
    openCompose(layer, aim);
  }
};

/**
A click anywhere but in a menu closes the open one.
*/
const onOutside = (layer: Layer, event: Event): void => {
  const inside = event
    .composedPath()
    .some(
      (node) =>
        isElement(node) &&
        (node.id === 'filter' || (isHTML(node) && node.dataset['menu'] === 'actions')),
    );
  const snapshot = layer.actor.getSnapshot();
  if (!inside && snapshot.matches({ menu: 'open' })) {
    touch(layer, { type: 'menu.close' });
  }
  if (!inside && snapshot.matches({ actions: 'open' })) {
    touch(layer, { type: 'actions.close' });
  }
};

/**
The layer's stylesheet for the pip window, which fills it: a sheet belongs to the window that made it.
*/
const rules = (win: PipWindow): CSSStyleSheet => {
  const sheet = new win.CSSStyleSheet();
  sheet.replaceSync(`${css} aside { left: 0; width: auto; }`);
  return sheet;
};

/**
The panel's own shadow root in the pip window, styled as the page's is: the theme variables ride on its body.
*/
const dress = (layer: Layer, win: PipWindow): ShadowRoot => {
  const { body } = win.document;
  const style = getComputedStyle(layer.host);
  for (const name of hudVariables) {
    body.style.setProperty(name, style.getPropertyValue(name));
  }
  body.style.cssText += 'background: var(--hud-bg, #07080a); margin: 0;';
  const host = win.document.createElement('div');
  body.append(host);
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.adoptedStyleSheets = [rules(win)];
  return shadow;
};

/**
What the page's document and shadow root hear of the panel, heard in the pip window until `signal` ends.
*/
const hear = (layer: Layer, { stop, win }: Pip, shadow: ShadowRoot): void => {
  const { signal } = stop;
  const early = { capture: true, signal };
  shadow.addEventListener(
    'click',
    (event) => {
      onSelect(layer, event);
    },
    { signal },
  );
  win.document.addEventListener(
    'click',
    (event) => {
      onOutside(layer, event);
    },
    early,
  );
  win.document.addEventListener(
    'keydown',
    (event) => {
      onKey(layer, event);
    },
    early,
  );
  win.addEventListener(
    'pagehide',
    () => {
      touch(layer, { type: 'dock' });
    },
    { signal },
  );
};

/**
The panel moved into the Picture-in-Picture window: with the keys, the thread clicks and the outside click that the page's document and shadow root hear; the window closing docks it.
*/
const enter = (layer: Layer, pip: Pip): void => {
  const shadow = dress(layer, pip.win);
  shadow.append(layer.panel);
  layer.home = shadow;
  hear(layer, pip, shadow);
};

/**
The panel's place follows the machine: in the pip window while the panel is `pip`, back among the page's own once it is not, the window closed.
*/
const float = (layer: Layer): void => {
  const { pip } = layer;
  if (!pip) {
    return;
  }
  if (!layer.actor.getSnapshot().matches({ panel: 'pip' })) {
    pip.stop.abort();
    layer.pip = undefined;
    layer.home = layer.shadow;
    layer.box.after(layer.panel);
    pip.win.close();
  } else if (layer.home === layer.shadow) {
    enter(layer, pip);
  }
};

/**
A window sized to the panel, or none when the browser refuses one.
*/
const request = async (layer: Layer): Promise<Pip[]> => {
  const { height, width } = layer.panel.getBoundingClientRect();
  try {
    const win = await documentPictureInPicture.requestWindow({
      height: Math.round(height),
      width: Math.round(width),
    });
    return [{ stop: new AbortController(), win }];
  } catch {
    return [];
  }
};

/**
Ask for the window inside a user gesture, then tell the machine; whether the browser gave one.
*/
const popOut = async (layer: Layer): Promise<boolean> => {
  const [pip] = await request(layer);
  if (!pip) {
    return false;
  }
  Object.assign(layer, { pip });
  touch(layer, { type: 'pop' });
  float(layer);
  return true;
};

/**
The pop-out control: a window is asked for inside the click, which is the user gesture it needs, then the machine is told; a `parked` panel's next gesture, this click's pointerdown included, is already doing it.
*/
const toggleFloat = async (layer: Layer): Promise<void> => {
  const snapshot = layer.actor.getSnapshot();
  if (snapshot.matches({ panel: 'pip' })) {
    touch(layer, { type: 'dock' });
  } else if (!snapshot.matches({ panel: 'parked' })) {
    await popOut(layer);
  }
};

/**
A reload closed the pip window and a new one needs a user gesture: while the panel is `parked`, the tab's first pointerdown or keydown asks for it again, and a refusal docks the panel for good.
*/
const repop = (layer: Layer, signal: AbortSignal): void => {
  const once = new AbortController();
  signal.addEventListener('abort', () => {
    once.abort();
  });
  const gesture = async (): Promise<void> => {
    once.abort();
    if (layer.actor.getSnapshot().matches({ panel: 'parked' }) && !(await popOut(layer))) {
      touch(layer, { type: 'dock' });
    }
  };
  for (const page of documents(layer)) {
    for (const type of ['keydown', 'pointerdown']) {
      page.addEventListener(
        type,
        () => {
          void gesture();
        },
        { capture: true, signal: once.signal },
      );
    }
  }
};

/**
Save the layer machine's snapshot where a reload finds it, then bring the page to it.
*/
const remember = (layer: Layer): void => {
  sessionStorage.setItem('hud:layer', JSON.stringify(layer.actor.getPersistedSnapshot()));
  sync(layer);
  const snapshot = layer.actor.getSnapshot();
  emit(layer, 'state', {
    draft: snapshot.matches({ pointer: 'composing' }) ? snapshot.context.aim : undefined,
    value: snapshot.value,
  });
  const view = viewOf(layer);
  const key = `${view.resolved}/${view.scope}`;
  if (key === layer.view) {
    return;
  }

  layer.view = key;
  emit(layer, 'view', view);
};

/**
A page script's `hud:paint`: the page is cloned at the dispatch, and `done` gets the PNG data URL, or '' when the paint failed.
*/
const answer = async (layer: Layer, { done, rect, scale }: HudEvents['paint']): Promise<void> => {
  done((await landed(layer.shoot(rect, scale, layer.window))) ?? '');
};

/**
The requests a page script dispatches on `port`: the host, or a framed page's own `<hud-link>`.
*/
const requests = (layer: Layer, port: Element, signal: AbortSignal): void => {
  port.addEventListener(
    'hud:paint',
    (event) => {
      void answer(layer, event.detail);
    },
    { signal },
  );
  port.addEventListener(
    'hud:compose',
    (event) => {
      composeAt(layer, event.detail);
    },
    { signal },
  );
  port.addEventListener(
    'hud:agent',
    (event) => {
      if (!act(layer, event.detail)) {
        event.preventDefault();
      }
    },
    { signal },
  );
  port.addEventListener(
    'hud:show',
    (event) => {
      show(layer, event.detail.id);
    },
    { signal },
  );
};

/**
The owner's moves a page script dispatches on `port`, a framed page's own `<hud-link>`: each is dispatched once on the host, where the layer's own are, and cancelled on `port` when the host cancels it. What the layer dispatched on `port` itself the host has already heard.
*/
const relay = (layer: Layer, port: Element, signal: AbortSignal): void => {
  for (const name of moves) {
    port.addEventListener(
      `hud:${name}`,
      (event) => {
        if (!told.has(event) && !tell(layer.host, event.type, event.detail)) {
          event.preventDefault();
        }
      },
      { signal },
    );
  }
};

/**
The keys and the pointer, heard in `page`: the layer's own document, or the framed page's.
*/
const watch = (layer: Layer, page: Document, signal: AbortSignal): void => {
  const options = { capture: true, signal };
  page.addEventListener(
    'keydown',
    (event) => {
      onKey(layer, event);
    },
    options,
  );
  page.addEventListener(
    'pointermove',
    (event) => {
      onHover(layer, event);
    },
    options,
  );
  page.addEventListener(
    'pointerdown',
    (event) => {
      onPress(layer, event);
    },
    options,
  );
  page.addEventListener(
    'pointerup',
    (event) => {
      onRelease(layer, event);
    },
    options,
  );
  page.addEventListener(
    'click',
    (event) => {
      onPick(layer, event);
      onOutside(layer, event);
    },
    options,
  );
};

const observe = (layer: Layer, signal: AbortSignal): void => {
  const schedule = (): void => {
    layer.frame ||= requestAnimationFrame(() => {
      layer.frame = 0;
      place(layer);
    });
  };
  const resize = new ResizeObserver(schedule);
  const mutation = new MutationObserver(schedule);
  for (const view of views(layer)) {
    resize.observe(view.document.documentElement);
    // the root, not the body: a framed image or drawing has none
    mutation.observe(view.document.documentElement, {
      attributes: true,
      characterData: true,
      childList: true,
      subtree: true,
    });
    view.addEventListener('scroll', schedule, { capture: true, signal });
    view.addEventListener('resize', schedule, { signal });
  }
  signal.addEventListener('abort', () => {
    resize.disconnect();
    mutation.disconnect();
    cancelAnimationFrame(layer.frame);
    // the next page's first change asks for a frame of its own
    layer.frame = 0;
  });
};

/**
Hear the page the layer is on, until `signal`: its gestures, its requests, its changes.
*/
const listen = (layer: Layer, signal: AbortSignal): void => {
  for (const page of documents(layer)) {
    watch(layer, page, signal);
  }
  for (const port of layer.ports) {
    requests(layer, port, signal);
  }
  // the host needs no relay: what is dispatched on it is already there
  const framed = layer.ports.difference(new Set([layer.host]));
  for (const port of framed) {
    relay(layer, port, signal);
  }
  observe(layer, signal);
};

const createLayer = (
  host: Element,
  shadow: ShadowRoot,
  { page, shoot, threads }: Required<Pick<Options, 'page' | 'shoot' | 'threads'>>,
): Layer => {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  shadow.adoptedStyleSheets = [sheet];
  const layer: Layer = {
    actor: revive((snapshot) => createActor(layerMachine, { snapshot }), 'hud:layer'),
    box: create('div', { hidden: true, id: 'box' }),
    fields: new Map(),
    frame: 0,
    home: shadow,
    homed: new Set(),
    host,
    page,
    panel: create('aside', { hidden: true }),
    pins: create('div', { id: 'pins' }),
    placed: new Map(),
    pop: (): void => {
      void toggleFloat(layer);
    },
    ports: new Set([host]),
    ready: false,
    refresh: (): void => {
      render(layer);
    },
    shadow,
    shoot,
    stop: new AbortController(),
    threads,
    window: globalThis,
  };
  shadow.append(layer.pins, layer.box, layer.panel);
  shadow.addEventListener('click', (event) => {
    onSelect(layer, event);
  });
  return layer;
};

/**
After `settle` milliseconds the page is taken to have drawn, and threads whose element is gone may be re-anchored.
*/
const settleAfter = (layer: Layer, signal: AbortSignal, settle: number): void => {
  const timer = setTimeout(() => {
    layer.ready = true;
    render(layer);
  }, settle);
  signal.addEventListener('abort', () => {
    clearTimeout(timer);
  });
};

/**
Put the layer on the page in `view`, whose `<hud-link>` is `port`: the tab's own at mount, a frame's on each of its loads. What listened to the last page stops, the page gets `settle` milliseconds to draw, and it is told the threads, the state and the view, as a mount tells them.
*/
const attach = (layer: Layer, [view, port]: [View, Element], settle: number): void => {
  layer.stop.abort();
  layer.homed.clear();
  Object.assign(layer, {
    announced: undefined,
    ports: new Set([layer.host, port]),
    ready: false,
    stop: new AbortController(),
    view: undefined,
    window: view,
  });
  const { signal } = layer.stop;
  settleAfter(layer, signal, settle);
  repop(layer, signal);
  render(layer);
  remember(layer);
  listen(layer, signal);
};

/**
Start the layer machine from its saved snapshot, `restore` the tab, and keep saving it.
*/
const start = (layer: Layer, served: boolean): void => {
  layer.actor.start();
  layer.actor.send({ type: 'restore' });
  // a persisted `local` survives a served page, never an unserved one
  layer.actor.send({ type: served ? 'link.server' : 'link.static' });
  layer.actor.subscribe(() => {
    remember(layer);
    float(layer);
  });
};

/**
Render the layer into `host` (default: the page's `<hud-link>`) and return its handle. The layer's machine and every
comment box are restored from sessionStorage, so a reload leaves the tab as it was. Given a `frame`, the page is the
frame's document and the layer stays in this one: each load of the frame is the next page, `page` its path.
*/
const mount = ({
  frame,
  host = document.querySelector('hud-link'),
  page = location.pathname,
  served = false,
  settle = settleTime,
  shoot = paint,
  threads = [],
}: Options = {}): Hud => {
  if (!host) {
    throw new Error('@jlg/hud: no <hud-link> element to mount into');
  }
  const root = create('div');
  host.append(root);
  const layer = createLayer(host, root.attachShadow({ mode: 'open' }), { page, shoot, threads });
  const controller = new AbortController();
  start(layer, served);
  attach(layer, [globalThis, host], settle);
  frame?.addEventListener(
    'load',
    () => {
      // a frame gone to another origin shows no document: the layer falls back on its own, where nothing is pinned
      const view = frame.contentDocument?.defaultView ?? globalThis;
      layer.page = view.location.pathname;
      attach(layer, [view, view.document.querySelector('hud-link') ?? host], settle);
    },
    { signal: controller.signal },
  );
  return {
    destroy: (): void => {
      controller.abort();
      layer.stop.abort();
      layer.pip?.stop.abort();
      layer.pip?.win.close();
      layer.actor.stop();
      uncross(layer);
      root.remove();
    },
    get link(): Link {
      return linkOf(layer);
    },
    get page(): string {
      return layer.page;
    },
    set page(value) {
      layer.page = value;
      render(layer);
    },
    pick: (): void => {
      pick(layer);
    },
    select: (id): void => {
      select(layer, id);
    },
    get threads(): Thread[] {
      return layer.threads;
    },
    set threads(value) {
      layer.threads = value;
      render(layer);
    },
  };
};

export {
  gather,
  type Hud,
  type HudEvents,
  type Inspect,
  type Link,
  type Message,
  mount,
  moves,
  type Options,
  pointAt,
  type Thread,
};
