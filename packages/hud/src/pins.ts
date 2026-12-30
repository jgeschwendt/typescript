// The pins, by hand: a numbered pin per thread at its anchor, the first component on the element. Its state is the
// element's own (`threads`, `hovered`, `resolved`, `selected`), its machines two tables, and everything it attaches
// lives one page, on the `signal` of the element's `view`.
import { isClipped, isVisible, nearest, placeOf, pointOf, resolve } from './anchor.js';
import type { Context } from './context.js';
import { glyph } from './glyph.js';
import type { HudLink, Point, Thread, View } from './link.js';
import type { Turn } from './thread.js';
import { cover, documentsOf, offsetOf, placeIn, windowsOf } from './view.js';

// a press travels this many pixels before it is a drag
const dragSlop = 3;
// a thread without a point sits at its element's centre, in percent
const middle = 50;
// a page gets this long to draw before a thread with no element is re-anchored, in milliseconds
const settleTime = 1500;

/**
How a pin looks, named for what its thread waits on: `unread` and `read` are the user's turn, `agent` the agent's and `work` the agent's with a status in flight, drawn as the agent's.
*/
type Look = 'agent' | 'read' | 'resolved' | 'unread' | 'work';

/**
The look of an open thread, by whose turn it is and that side's receipt: the agent's turn looks the same read or not.
*/
const looks: Record<Turn, Record<'read' | 'unread', Look>> = {
  agent: { read: 'agent', unread: 'agent' },
  user: { read: 'read', unread: 'unread' },
};

/**
A pointer's hold on a pin: `pressed` until it travels past the slop, `dragging` after.
*/
type Grip = 'dragging' | 'idle' | 'pressed';

type Motion = 'drop' | 'press' | 'pull';

/**
The grip: every motion each state takes and the state it lands in; a motion a state does not list is refused there, so a second press while one is held starts nothing.
*/
const grips: Record<Grip, Partial<Record<Motion, Grip>>> = {
  dragging: { drop: 'idle' },
  idle: { press: 'pressed' },
  pressed: { drop: 'idle', pull: 'dragging' },
};

/**
A thread as the pins read it: where it is pinned, the size of its box (none for a point), when it was born, and what its pin says.
*/
type Pin = Point & {
  born: number;
  context: Context;
  height: number;
  id: string;
  label: string;
  look: Look;
  width: number;
};

type Ring = 'hovered' | 'selected';

/**
One page's pins: the box they sit in, a button per thread shown and the frame of its box, the outline of the hovered and of the selected thread's element, what re-anchoring needs (`ready` once the page has settled, `since` when the page loaded, `homed` the threads already tried), and the page itself, its `view`.
*/
type Layer = {
  box: HTMLElement;
  buttons: Map<string, HTMLButtonElement>;
  frames: Map<string, HTMLElement>;
  grip: Grip;
  homed: Set<string>;
  link: HudLink;
  pins: Pin[];
  ready: boolean;
  rings: Record<Ring, HTMLElement>;
  since: number;
  view: View;
};

/**
What a child is placed in: a layer's `box`, and the `view` whose viewport its place is read in (the element's own without one).
*/
type Sheet = Readonly<{ box: HTMLElement; view?: View }>;

const isContext = (value: unknown): value is Context =>
  typeof value === 'object' &&
  value !== null &&
  ['label', 'selector', 'tag'].every((key) => typeof Reflect.get(value, key) === 'string');

const percentOf = (value: unknown, none = middle): number =>
  typeof value === 'number' ? value : none;

/**
When a thread was born: its opening message's `at`, not a number when it carries none.
*/
const bornAt = ({ messages }: Thread): number => {
  const list: unknown[] = Array.isArray(messages) ? messages : [];
  const [first] = list;
  return Date.parse(
    typeof first === 'object' && first !== null && 'at' in first ? String(first.at) : '',
  );
};

/**
How a thread looks, wherever it is drawn: resolved, else by whose turn it is and that side's receipt, the agent's with a status in flight its `work`.
*/
const lookOf = ({ activity, read, status, turn }: Thread): Look => {
  if (status === 'resolved') {
    return 'resolved';
  }
  const look = looks[turn === 'user' ? 'user' : 'agent'][read === true ? 'read' : 'unread'];
  return look === 'agent' && typeof activity === 'string' ? 'work' : look;
};

/**
What a thread's pin, and its card, says: an open one its place among the page's open threads, a resolved one a check.
*/
const labelOf = ({ threads }: HudLink, thread: Thread): string => {
  const open = threads
    .values()
    .filter(({ status }) => status !== 'resolved')
    .toArray();
  return open.includes(thread) ? String(open.indexOf(thread) + 1) : '✓';
};

/**
Every thread that names an element, as a pin, labelled as `labelOf` says.
*/
const pinsOf = (link: HudLink): Pin[] => {
  const all = link.threads.values().toArray();
  return all
    .map((thread) => {
      const { context, height, id, left, top, width } = thread;
      return isContext(context)
        ? {
            born: bornAt(thread),
            context,
            height: percentOf(height, 0),
            id,
            label: labelOf(link, thread),
            left: percentOf(left),
            look: lookOf(thread),
            top: percentOf(top),
            width: percentOf(width, 0),
          }
        : undefined;
    })
    .filter((pin) => pin !== undefined);
};

/**
Take `motion` when the grip's state lists it; refused, the grip stays as it was.
*/
const take = (layer: Layer, motion: Motion): void => {
  layer.grip = grips[layer.grip][motion] ?? layer.grip;
};

/**
Re-pin the thread `id` to `point` on `element` by the element's own `anchor`; the pin moves when the thread comes back.
*/
const repin = async (
  { link }: Layer,
  id: string,
  [element, point]: [Element, Point],
): Promise<void> => {
  try {
    await link.anchor(id, element, point);
  } catch {
    // a write the server refuses, or one cut off with its connection, changes nothing: the pin stays where it was
  }
};

/**
Move `node`, a child of the sheet's `box`, to the place `at`, on whole pixels so a glyph's box lands on the device grid.
*/
const moveTo = ({ box, view }: Sheet, node: HTMLElement, at: Point): void => {
  const origin = box.getBoundingClientRect();
  const offset = view ? offsetOf(view) : { left: 0, top: 0 };
  Object.assign(node.style, {
    left: `${Math.round(at.left + offset.left - origin.left)}px`,
    top: `${Math.round(at.top + offset.top - origin.top)}px`,
  });
};

/**
The element of the page a pin's selector names, when it renders.
*/
const shown = ({ view }: Layer, { context }: Pin): Element | undefined => {
  const element = resolve(context.selector, view.document);
  return element && isVisible(element) ? element : undefined;
};

/**
The outline of the hovered or the selected thread's element, drawn in the shadow root over it, so the page's own element is never touched; the hovered one gives way where it is the selected one too.
*/
const circle = (layer: Layer, name: Ring): void => {
  const { link, pins, rings } = layer;
  const pin = pins.find(({ id }) => id === link[name]);
  const element = pin && shown(layer, pin);
  const ring = rings[name];
  ring.hidden = !element || (name === 'hovered' && link.hovered === link.selected);
  if (!element || ring.hidden) {
    return;
  }
  const { height, left, top, width } = element.getBoundingClientRect();
  moveTo(layer, ring, { left, top });
  Object.assign(ring.style, { height: `${height}px`, width: `${width}px` });
};

/**
Draw `node`, a child of the sheet's `box`, as the rectangle from the viewport place `start` to `end`.
*/
const stretch = (sheet: Sheet, node: HTMLElement, [start, end]: [Point, Point]): void => {
  moveTo(sheet, node, start);
  Object.assign(node.style, {
    height: `${end.top - start.top}px`,
    width: `${end.left - start.left}px`,
  });
};

/**
Put `button` at its pin's place on its element: a point's at the point, a box's at its far corner, the `frame` drawn back to the near one, a point having none. One whose element is missing, hidden, or scrolled out of a clipping box is unplaced: no pin.
*/
const put = (layer: Layer, pin: Pin, [button, frame]: [HTMLButtonElement, HTMLElement]): void => {
  const { height, left, top, width } = pin;
  const element = shown(layer, pin);
  const at = element && placeOf(element, { left: left + width, top: top + height });
  button.hidden = !element || !at || isClipped(element, at);
  frame.hidden = button.hidden || width + height === 0;
  if (!element || !at || button.hidden) {
    return;
  }
  moveTo(layer, button, at);
  stretch(layer, frame, [placeOf(element, pin), at]);
};

/**
Lay the box over the page, then place every pin, then the outlines.
*/
const place = (layer: Layer): void => {
  cover(layer.view, layer.box);
  for (const pin of layer.pins) {
    const button = layer.buttons.get(pin.id);
    const frame = layer.frames.get(pin.id);
    if (button && frame) {
      put(layer, pin, [button, frame]);
    }
  }
  circle(layer, 'hovered');
  circle(layer, 'selected');
};

/**
A press on a pin: past the slop it is a drag, the pin following the pointer, and dropped on an element of the page it re-pins its thread there, at the point under the pointer, a box keeping its size from there; short of the slop it is a click. A cancelled pointer drops nowhere. Framed, the pointer is heard in the frame and around it alike, each place read in the page's viewport.
*/
const drag = (
  layer: Layer,
  down: PointerEvent,
  [id, button]: [string, HTMLButtonElement],
): void => {
  if (grips[layer.grip].press === undefined) {
    return;
  }
  take(layer, 'press');
  const gesture = new AbortController();
  const signal = AbortSignal.any([gesture.signal, layer.view.signal]);
  const move = (event: PointerEvent): void => {
    const at = placeIn(layer.view, event);
    const start = placeIn(layer.view, down);
    if (Math.hypot(at.left - start.left, at.top - start.top) > dragSlop) {
      take(layer, 'pull');
    }
    Object.assign(button.dataset, { drag: String(layer.grip === 'dragging') });
    moveTo(layer, button, at);
  };
  const drop = (event: PointerEvent): void => {
    const at = placeIn(layer.view, event);
    const target =
      event.type === 'pointerup' && layer.grip === 'dragging'
        ? layer.view.document.elementFromPoint(at.left, at.top)
        : undefined;
    gesture.abort();
    take(layer, 'drop');
    Object.assign(button.dataset, { drag: 'false' });
    if (target && !layer.link.contains(target)) {
      void repin(layer, id, [target, pointOf(target, at)]);
    }
    place(layer);
  };
  const hear = (page: Document): void => {
    page.addEventListener('pointermove', move, { signal });
    page.addEventListener('pointerup', drop, { signal });
    page.addEventListener('pointercancel', drop, { signal });
  };
  for (const page of documentsOf(layer.view)) {
    hear(page);
  }
};

/**
The dashed frame of the thread `id`'s box, drawn under its pin.
*/
const frameOf = (layer: Layer, id: string): HTMLElement => {
  const frame = document.createElement('div');
  Object.assign(frame.dataset, { frame: 'true' });
  layer.frames.set(id, frame);
  return frame;
};

/**
The pin of the thread `id`, marked with it (`data-id`): a button that selects its thread on a click, says it hovered while the pointer is on it, and can be dragged to another element.
*/
const make = (layer: Layer, id: string): HTMLButtonElement => {
  const { link } = layer;
  const options = { signal: layer.view.signal };
  const button = document.createElement('button');
  button.addEventListener(
    'click',
    () => {
      link.selected = id;
    },
    options,
  );
  button.addEventListener(
    'pointerdown',
    (event) => {
      drag(layer, event, [id, button]);
    },
    options,
  );
  button.addEventListener(
    'pointerenter',
    () => {
      link.hovered = id;
    },
    options,
  );
  button.addEventListener(
    'pointerleave',
    () => {
      link.hovered = undefined;
    },
    options,
  );
  layer.buttons.set(id, button);
  layer.box.append(frameOf(layer, id), button);
  return button;
};

/**
A thread whose selector resolves to nothing in the page is pinned, once a page load, to the live element its context names, at the same point on it: the element's `anchor`, with that element's context. Never before the page has settled, never a thread born after this page loaded, nor one pinned to an element's id (a bare `#id`): a tab that had the element anchored either, so here it stays unplaced.
*/
const rehome = (layer: Layer, all: Pin[]): void => {
  const page = layer.view.document;
  const lost = all.filter(
    ({ born, context, id }) =>
      layer.ready &&
      !layer.homed.has(id) &&
      !(born > layer.since) &&
      !/^#(?!.* > )/u.test(context.selector) &&
      !resolve(context.selector, page),
  );
  for (const { context, id, left, top } of lost) {
    layer.homed.add(id);
    const target = nearest(context, page);
    if (target) {
      void repin(layer, id, [target, { left, top }]);
    }
  }
};

/**
Mark the pin's button, made on its first render and kept after, so a pin held or focused stays the same node: its number, its look and whether its thread is hovered or selected.
*/
const mark = (layer: Layer, { id, label, look }: Pin): void => {
  const { buttons, link } = layer;
  const button = buttons.get(id) ?? make(layer, id);
  const { label: drawn } = button.dataset;
  if (drawn !== label) {
    button.replaceChildren(glyph(label));
  }
  button.setAttribute('aria-label', `thread ${label} · ${look}`);
  Object.assign(button.dataset, {
    hovered: String(id === link.hovered),
    id,
    label,
    look,
    selected: String(id === link.selected),
  });
};

/**
Take away the button and the frame of every pin no longer among the layer's.
*/
const prune = ({ buttons, frames, pins }: Layer): void => {
  const gone = buttons.keys().filter((id) => pins.every((pin) => pin.id !== id));
  for (const id of gone) {
    buttons.get(id)?.remove();
    buttons.delete(id);
    frames.get(id)?.remove();
    frames.delete(id);
  }
};

/**
Draw the element's state: a pin per thread shown, a resolved one only while `resolved` threads are shown, and none left for a thread that is gone.
*/
const render = (layer: Layer): void => {
  const { link } = layer;
  const all = pinsOf(link);
  layer.pins = all.filter(({ look }) => link.resolved || look !== 'resolved');
  prune(layer);
  for (const pin of layer.pins) {
    mark(layer, pin);
  }
  place(layer);
  // last: a server that answers within the write draws the re-pinned thread before this render returns
  rehome(layer, all);
};

const ringOf = (name: Ring): HTMLElement => {
  const ring = document.createElement('div');
  Object.assign(ring.dataset, { ring: name });
  return ring;
};

/**
Run `schedule` on every change of the page of `view` and of the element's own document, every scroll and resize of either window, until the view's `signal` aborts.
*/
const watchLayout = (view: View, schedule: () => void): void => {
  const { signal } = view;
  const resize = new ResizeObserver(schedule);
  const mutation = new MutationObserver(schedule);
  for (const page of documentsOf(view)) {
    resize.observe(page.documentElement);
    // the root, not the body: an image or a drawing shown alone has none
    mutation.observe(page.documentElement, {
      attributes: true,
      characterData: true,
      childList: true,
      subtree: true,
    });
  }
  for (const each of windowsOf(view)) {
    each.addEventListener('scroll', schedule, { capture: true, signal });
    each.addEventListener('resize', schedule, { signal });
  }
  signal.addEventListener('abort', () => {
    resize.disconnect();
    mutation.disconnect();
  });
};

/**
Run `again` a frame after the page of `view` scrolls, resizes or changes, or the element's own window resizes, once however many changes there were, until the view's `signal` aborts: how the pins, and whatever else stands on the page, follow its layout.
*/
const follow = (view: View, again: () => void): void => {
  // a page already gone, a shell's before its frame first loads, is never followed
  if (view.signal.aborted) {
    return;
  }
  const layer = { frame: 0 };
  const schedule = (): void => {
    layer.frame ||= requestAnimationFrame(() => {
      layer.frame = 0;
      again();
    });
  };
  watchLayout(view, schedule);
  view.signal.addEventListener('abort', () => {
    cancelAnimationFrame(layer.frame);
  });
};

/**
Draw the pins on each of the element's events, and once more when the page has had its time to settle, from when lost threads may be re-anchored; until `signal` aborts, which takes the pins off.
*/
const listen = (layer: Layer, signal: AbortSignal): void => {
  const draw = (): void => {
    render(layer);
  };
  for (const name of ['hovered', 'resolved', 'selected', 'threads']) {
    layer.link.addEventListener(name, draw, { signal });
  }
  const settle = setTimeout(() => {
    layer.ready = true;
    draw();
  }, settleTime);
  signal.addEventListener('abort', () => {
    clearTimeout(settle);
    layer.box.remove();
  });
};

/**
Put the pins on `link`, in its shadow `root`, for the page the element shows now, its `view`: all of it ends when the view's `signal` aborts, as the frame loads the next page or the element leaves the document.
*/
const pins = (link: HudLink, root: ShadowRoot): void => {
  const { view } = link;
  const layer: Layer = {
    box: document.createElement('div'),
    buttons: new Map(),
    frames: new Map(),
    grip: 'idle',
    homed: new Set(),
    link,
    pins: [],
    ready: false,
    rings: { hovered: ringOf('hovered'), selected: ringOf('selected') },
    since: Date.now(),
    view,
  };
  layer.box.id = 'pins';
  layer.box.append(layer.rings.hovered, layer.rings.selected);
  root.append(layer.box);
  follow(view, () => {
    place(layer);
  });
  listen(layer, view.signal);
  render(layer);
};

export {
  type Grip,
  type Look,
  type Motion,
  type Sheet,
  dragSlop,
  follow,
  grips,
  isContext,
  labelOf,
  lookOf,
  looks,
  moveTo,
  pins,
  settleTime,
  stretch,
};
