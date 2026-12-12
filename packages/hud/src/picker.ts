// The picker and compose, by hand: `c` aims a comment at an element of the page, a click a point and a drag a box, and
// a popover beside a hollow pin takes its words. A comment aimed asks the page for its state (`hud:context`), and a box
// is painted as it is released. Its machine is one table of modes, its draft lives in the tab, and everything it
// attaches lives one page, on the `signal` of the element's `view`.
import { boxOf, holding, isClipped, isVisible, placeOf, pointOf, resolve } from './anchor.js';
import { contextOf } from './context.js';
import { glyph } from './glyph.js';
import { inspectOf } from './inspect.js';
import type { Aim, HudLink, Inspect, Opening, Point, Rect, Span, View } from './link.js';
import { dragSlop, follow, isContext, moveTo, stretch } from './pins.js';
import { cover, documentsOf, isElement, placeIn } from './view.js';

// the popover keeps this far from the viewport's edges, in pixels
const edge = 8;
// from a pin's centre to the popover beside it: half a pin and the tie between them, in pixels
const gap = 23;
// a comment aimed at an element and no point sits at its centre, in percent
const middle = 50;
const centre: Readonly<Point> = { left: middle, top: middle };
// the popover's top stands this far above its pin's centre, so its tie meets the pin, in pixels
const rise = 17;

/**
What the pointer is doing: `picking` once the picker is on, `marking` while a press is held inside the slop, `boxing` once it has travelled past, `composing` while the popover is open.
*/
type Mode = 'boxing' | 'composing' | 'idle' | 'marking' | 'picking';

type Step = 'aim' | 'cancel' | 'move' | 'pick' | 'press' | 'send';

/**
The picker: every step each mode takes and the mode it lands in; a step a mode does not list is refused there, so a release with no press aims nothing. An aim ends a press, a click's or a drag's, in compose; a cancel or a send ends compose, and `pick` leaves it for the picker again.
*/
const modes: Record<Mode, Partial<Record<Step, Mode>>> = {
  boxing: { aim: 'composing' },
  composing: { cancel: 'idle', pick: 'picking', send: 'idle' },
  idle: { pick: 'picking' },
  marking: { aim: 'composing', move: 'boxing' },
  picking: { cancel: 'idle', pick: 'idle', press: 'marking' },
};

/**
A comment being composed: where it is aimed, on the element `selector` names, and its words so far.
*/
type Draft = Aim & { selector: string; text: string };

/**
What rides beside a draft: its box's `image` once painted, and the `inspect` the page attached as it was aimed.
*/
type Attached = Pick<Opening, 'image' | 'inspect'>;

/**
The open compose: its `draft` and what is `attached` to it, the hollow `pin` standing where the thread's will, and the `popover` whose `picture` shows the box's image and whose `area` takes the words.
*/
type Compose = {
  area: HTMLTextAreaElement;
  attached: Attached;
  draft: Draft;
  picture: HTMLImageElement;
  pin: HTMLButtonElement;
  popover: HTMLElement;
};

/**
What a hollow pin stands on: its aim on the element `selector` names, and the frame of its box, a point's frame having no size.
*/
type Ghost = [Aim & { selector: string }, HTMLElement];

/**
One page's picker: the box it draws in, the `outline` of what the pointer aims at, where a press went `down`, every hollow pin `placed` with its aim and its frame, those `sent` and waiting for their thread by its id, the `page`'s own cursor and selection while the picker holds them, and the page itself, its `view`.
*/
type Layer = {
  box: HTMLElement;
  compose: Compose | undefined;
  down: (Point & { target: Element }) | undefined;
  link: HudLink;
  mode: Mode;
  outline: HTMLElement;
  page: Pick<CSSStyleDeclaration, 'cursor' | 'userSelect'> | undefined;
  placed: Map<HTMLButtonElement, Ghost>;
  root: ShadowRoot;
  sent: Map<string, HTMLButtonElement>;
  view: View;
};

/**
What the element's `pick` and `compose` reach of its picker, for one connection.
*/
type Picker = { compose: (element: Element, point?: Point) => void; pick: () => void };

/**
The types a kept draft's fields may have: a box's size is there or not.
*/
const kinds: Record<keyof Draft, string[]> = {
  height: ['number', 'undefined'],
  left: ['number'],
  selector: ['string'],
  text: ['string'],
  top: ['number'],
  width: ['number', 'undefined'],
};

const isDraft = (value: unknown): value is Draft =>
  typeof value === 'object' &&
  value !== null &&
  Object.entries(kinds).every(([key, types]) => types.includes(typeof Reflect.get(value, key)));

/**
What the tab keeps of a draft, each under its own key: the draft itself (`compose`), its box's `image` and its `inspect`.
*/
type Kept = 'compose' | 'image' | 'inspect';

/**
Every kind the tab keeps, forgotten together when compose closes.
*/
const keptKinds: Kept[] = ['compose', 'image', 'inspect'];

/**
Where the tab keeps the draft of the layer's page, or what rides beside it: sessionStorage, by the page's path, the frame's when it is framed, so a reload finds it and another page never does.
*/
const keyOf = ({ view }: Layer, kind: Kept = 'compose'): string =>
  `hud:${kind}:${view.window.location.pathname}`;

const keep = (layer: Layer, draft: Draft): void => {
  sessionStorage.setItem(keyOf(layer), JSON.stringify(draft));
};

/**
Keep `value` beside the draft, or forget it for none; one too big for the tab's storage rides this load only.
*/
const stow = (layer: Layer, kind: Kept, value: string | undefined): void => {
  sessionStorage.removeItem(keyOf(layer, kind));
  if (value === undefined) {
    return;
  }
  try {
    sessionStorage.setItem(keyOf(layer, kind), value);
  } catch {
    // too big for the tab: the draft goes on without it after a reload
  }
};

const json: (text: string) => unknown = JSON.parse;

/**
What the tab kept, as JSON; undefined for what is not.
*/
const parsed = (text: string): unknown => {
  try {
    return json(text);
  } catch {
    return undefined;
  }
};

/**
The draft the tab kept for this page, undefined for none or for anything that is not one.
*/
const recall = (layer: Layer): Draft | undefined => {
  const kept = parsed(sessionStorage.getItem(keyOf(layer)) ?? 'null');
  return isDraft(kept) ? kept : undefined;
};

/**
Whether a kept inspect is one: a JSON object.
*/
const isInspect = (value: unknown): value is Inspect =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
What the tab kept beside this page's draft: its image, and its inspect when that is a JSON object.
*/
const recallAttached = (layer: Layer): Attached => {
  const inspect = parsed(sessionStorage.getItem(keyOf(layer, 'inspect')) ?? 'null');
  return {
    image: sessionStorage.getItem(keyOf(layer, 'image')) ?? undefined,
    inspect: isInspect(inspect) ? inspect : undefined,
  };
};

const isIn = ({ mode }: Layer, ...among: Mode[]): boolean => among.includes(mode);

/**
The page's cursor is a crosshair and its text unselectable while a comment is aimed; what the page had is kept.
*/
const cross = (layer: Layer): void => {
  const { style } = layer.view.document.documentElement;
  layer.page ??= { cursor: style.cursor, userSelect: style.userSelect };
  Object.assign(style, { cursor: 'crosshair', userSelect: 'none' });
};

/**
Give the page its own cursor and selection back, and hide the outline.
*/
const uncross = (layer: Layer): void => {
  Object.assign(layer.view.document.documentElement.style, layer.page);
  layer.page = undefined;
  layer.outline.hidden = true;
};

/**
Take a hollow pin, and its frame, off.
*/
const drop = (layer: Layer, pin: HTMLButtonElement): void => {
  layer.placed.get(pin)?.[1].remove();
  layer.placed.delete(pin);
  pin.remove();
};

/**
Close compose: the popover goes, with every hollow pin not waiting for its thread, and the tab forgets the draft and what rode beside it.
*/
const close = (layer: Layer): void => {
  const waiting = new Set(layer.sent.values());
  const stale = layer.placed.keys().filter((pin) => !waiting.has(pin));
  layer.compose?.popover.remove();
  layer.compose = undefined;
  for (const pin of stale) {
    drop(layer, pin);
  }
  for (const kind of keptKinds) {
    sessionStorage.removeItem(keyOf(layer, kind));
  }
};

/**
Take each of `steps` in turn, one its mode does not list refused, then bring the page to the mode: the crosshair while a comment is aimed, no compose outside `composing`, and no thread open beside it (㉕).
*/
const step = (layer: Layer, ...steps: Step[]): void => {
  for (const each of steps) {
    layer.mode = modes[layer.mode][each] ?? layer.mode;
  }
  (isIn(layer, 'boxing', 'marking', 'picking') ? cross : uncross)(layer);
  if (isIn(layer, 'composing')) {
    layer.link.selected = undefined;
  } else {
    close(layer);
  }
};

/**
Enter the picker, from compose too; already picking, it stays.
*/
const enter = (layer: Layer): void => {
  if (!isIn(layer, 'picking')) {
    step(layer, 'pick');
  }
};

/**
Number a hollow pin as the next open thread of the page.
*/
const renumber = ({ link }: Layer, pin: HTMLButtonElement | undefined): void => {
  const live = link.threads.values().filter(({ status }) => status !== 'resolved');
  const label = String(live.toArray().length + 1);
  pin?.replaceChildren(glyph(label));
  pin?.setAttribute('aria-label', `new thread ${label}`);
};

/**
A hollow pin for `aim`, standing in until its thread's own pin arrives, and the dashed frame of its box, drawn under it.
*/
const hollow = (layer: Layer, at: Ghost[0]): HTMLButtonElement => {
  const frame = document.createElement('div');
  const pin = document.createElement('button');
  Object.assign(frame.dataset, { frame: 'true' });
  pin.tabIndex = -1;
  renumber(layer, pin);
  layer.placed.set(pin, [at, frame]);
  layer.box.append(frame, pin);
  return pin;
};

/**
Put the popover beside its pin at `at`: on its right, on its left where the right has no room, and inside the page's viewport either way; its tie to the pin is drawn only where it stands beside it.
*/
const beside = (layer: Layer, popover: HTMLElement, at: Point): void => {
  const { height, width } = popover.getBoundingClientRect();
  const { innerHeight, innerWidth } = layer.view.window;
  const side = at.left + gap + width > innerWidth - edge ? 'left' : 'right';
  const wanted = {
    left: side === 'left' ? at.left - gap - width : at.left + gap,
    top: at.top - rise,
  };
  const left = Math.max(edge, Math.min(wanted.left, innerWidth - edge - width));
  const top = Math.max(edge, Math.min(wanted.top, innerHeight - edge - height));
  moveTo(layer, popover, { left, top });
  Object.assign(popover.dataset, {
    side: left === wanted.left && top === wanted.top ? side : 'none',
  });
};

/**
Put a hollow pin at its aim on its element, as a thread's pin is: a point's at the point, a box's at its far corner, its frame drawn back to the near one; unplaced where the element is missing, hidden or clipped away. Answers where it stands.
*/
const put = (layer: Layer, pin: HTMLButtonElement, [aim, frame]: Ghost): Point | undefined => {
  const { height = 0, left, selector, top, width = 0 } = aim;
  const found = resolve(selector, layer.view.document);
  const element = found && isVisible(found) ? found : undefined;
  const at = element && placeOf(element, { left: left + width, top: top + height });
  pin.hidden = !element || !at || isClipped(element, at);
  frame.hidden = pin.hidden;
  if (element && at && !pin.hidden) {
    moveTo(layer, pin, at);
    stretch(layer, frame, [placeOf(element, aim), at]);
  }
  return pin.hidden ? undefined : at;
};

/**
Lay the box over the page, then place every hollow pin, and the popover beside its own while that one is placed.
*/
const place = (layer: Layer): void => {
  cover(layer.view, layer.box);
  for (const [pin, ghost] of layer.placed) {
    const at = put(layer, pin, ghost);
    if (at && pin === layer.compose?.pin) {
      beside(layer, layer.compose.popover, at);
    }
  }
};

/**
A sent comment's hollow pin goes once its thread is among the page's: the thread's own pin has taken its place.
*/
const settle = (layer: Layer): void => {
  const arrived = layer.sent.entries().filter(([id]) => layer.link.threads.has(id));
  for (const [id, pin] of arrived) {
    layer.sent.delete(id);
    drop(layer, pin);
  }
};

/**
Open the thread a compose describes, by the element's own `open`, its image and inspect beside its aim: its id, or undefined when the server refuses it, the connection ends first, or its element is gone.
*/
const post = async (
  { link, view }: Layer,
  { attached, draft: { selector, text, ...at } }: Compose,
): Promise<string | undefined> => {
  const element = resolve(selector, view.document);
  const opened = (): Promise<string> | undefined =>
    element && link.open(element, text.trim(), { ...at, ...attached });
  try {
    return await opened();
  } catch {
    return undefined;
  }
};

/**
Post the compose with its box held shut while the send is out, then marked failed or not, the focus back on it: the thread's id, or undefined.
*/
const attempt = async (layer: Layer, compose: Compose): Promise<string | undefined> => {
  const { area } = compose;
  area.disabled = true;
  const id = await post(layer, compose);
  area.disabled = false;
  Object.assign(area.dataset, { failed: String(id === undefined) });
  area.focus();
  return id;
};

/**
Send the words: nothing for none. Taken, compose closes and the hollow pin stays until the thread arrives; refused, the words stay in the box, marked failed, the focus on them. A compose cancelled while its send was out is already gone.
*/
const send = async (layer: Layer, compose: Compose): Promise<void> => {
  const { draft, pin } = compose;
  if (draft.text.trim() === '') {
    return;
  }
  const id = await attempt(layer, compose);
  if (id === undefined || layer.compose !== compose) {
    return;
  }

  layer.sent.set(id, pin);
  step(layer, 'send');
  settle(layer);
};

/**
The box a draft's words are typed in: each keystroke kept in the tab, never sent.
*/
const areaOf = (layer: Layer, draft: Draft): HTMLTextAreaElement => {
  const area = document.createElement('textarea');
  Object.assign(area, { placeholder: 'comment', rows: 2, value: draft.text });
  area.setAttribute('aria-label', 'comment');
  area.addEventListener('input', () => {
    draft.text = area.value;
    keep(layer, draft);
    Object.assign(area.dataset, { failed: 'false' });
  });
  return area;
};

/**
The popover: the `picture` of its box above the `area`, and the line that says its keys.
*/
const popoverOf = (picture: HTMLImageElement, area: HTMLTextAreaElement): HTMLElement => {
  const hint = document.createElement('small');
  const popover = document.createElement('div');
  hint.textContent = 'enter to send · esc to cancel';
  popover.id = 'compose';
  popover.append(picture, area, hint);
  return popover;
};

/**
Show the compose's image in its popover, hidden while it has none, and keep it in the tab beside the draft.
*/
const display = (layer: Layer, { attached: { image }, picture }: Compose): void => {
  Object.assign(picture, { hidden: image === undefined, src: image ?? '' });
  stow(layer, 'image', image);
  place(layer);
};

/**
The compose of `draft` with what is `attached` to it: its hollow pin, and its popover's picture and box.
*/
const composeOf = (layer: Layer, draft: Draft, attached: Attached): Compose => {
  const area = areaOf(layer, draft);
  const picture = Object.assign(document.createElement('img'), { alt: 'screenshot of the box' });
  return {
    area,
    attached,
    draft,
    picture,
    pin: hollow(layer, draft),
    popover: popoverOf(picture, area),
  };
};

/**
Open compose on `draft` with what is `attached` to it: a hollow pin at its aim and, beside it, the popover, its box's image when it has one above the box holding the draft's words and the focus. Enter sends, Shift+Enter is a new line. Answers the compose.
*/
const open = (layer: Layer, draft: Draft, attached: Attached): Compose => {
  const compose = composeOf(layer, draft, attached);
  const { area } = compose;
  area.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.shiftKey) {
      return;
    }

    event.preventDefault();
    void send(layer, compose);
  });
  layer.box.append(compose.popover);
  layer.compose = compose;
  keep(layer, draft);
  stow(layer, 'inspect', attached.inspect && JSON.stringify(attached.inspect));
  display(layer, compose);
  area.focus();
  return compose;
};

/**
Aim a comment: the press, when none is held, and its release, into compose on `draft`, with what is `attached` to it.
*/
const aimAt = (layer: Layer, draft: Draft, attached: Attached): Compose => {
  step(layer, 'press', 'aim');
  return open(layer, draft, attached);
};

/**
A paint's image, or undefined when it failed: a failed paint leaves the comment without one.
*/
const landed = async (pending: Promise<string>): Promise<string | undefined> => {
  try {
    return await pending;
  } catch {
    return undefined;
  }
};

/**
Paint the page's viewport `rect` now, as the page looks as the box is released, by the element's `shoot`; the image joins `compose` when it lands, unless compose has closed or the paint failed.
*/
const capture = async (layer: Layer, compose: Compose, rect: Rect): Promise<void> => {
  const image = await landed(layer.link.shoot(rect, { window: layer.view.window }));
  if (image === undefined || layer.compose !== compose) {
    return;
  }

  compose.attached.image = image;
  display(layer, compose);
};

/**
The element's `compose`: a point comment aimed at `element`, as a click while picking would, or, where an open thread of the page is already anchored on it, that thread selected. An element of hud's own, out of the document or not in the page (the shell's own, when framed) is ignored, and so is any while a press is held or a comment is being composed.
*/
const composeAt = (layer: Layer, element: Element, { left, top }: Point): void => {
  const { link, root, view } = layer;
  if (
    !element.isConnected ||
    element.ownerDocument !== view.document ||
    link.contains(element) ||
    root.contains(element) ||
    !isIn(layer, 'idle', 'picking')
  ) {
    return;
  }
  const held = link.threads
    .values()
    .find(
      ({ context, status }) =>
        status !== 'resolved' &&
        isContext(context) &&
        resolve(context.selector, view.document) === element,
    );
  if (held) {
    link.selected = held.id;
    return;
  }
  enter(layer);
  const inspect = inspectOf(element, { left, top });
  aimAt(layer, { left, selector: contextOf(element).selector, text: '', top }, { inspect });
};

/**
The element an event aims at while picking: its target, an element of the page, unless the event came through hud itself.
*/
const pickable = (layer: Layer, event: Event): Element | undefined => {
  const { target } = event;
  return !event.composedPath().includes(layer.link) &&
    isElement(target) &&
    target.ownerDocument === layer.view.document &&
    isIn(layer, 'marking', 'picking')
    ? target
    : undefined;
};

/**
Whether keys pressed in `target` are typing: a field, or anything editable; from any window, the page's or the element's own.
*/
const isEditable = (target: EventTarget | undefined): boolean =>
  isElement(target) &&
  (Reflect.get(target, 'isContentEditable') === true || target.matches('input, select, textarea'));

/**
Escape ends the picker or compose, the nearest thing open, so it is spent (its default prevented) and nothing under it closes too; `c` alone, not held and not typed into a field, turns the picker on, or off again.
*/
const onKey = (layer: Layer, event: KeyboardEvent): void => {
  const [target] = event.composedPath();
  if (event.key === 'Escape') {
    if (!isIn(layer, 'idle')) {
      event.preventDefault();
    }
    step(layer, 'cancel');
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
  step(layer, 'pick');
};

/**
The rectangle a press at `down` has dragged out to `at`.
*/
const spanOf = ({ left, top }: Point, at: Point): Span => ({
  bottom: Math.max(top, at.top),
  left: Math.min(left, at.left),
  right: Math.max(left, at.left),
  top: Math.min(top, at.top),
});

/**
The rectangle `span` by its place and size, as a painter takes it.
*/
const rectOf = ({ bottom, left, right, top }: Span): Rect => ({
  height: bottom - top,
  left,
  top,
  width: right - left,
});

/**
A press aiming a comment is hud's alone: the page under it, a draggable chart say, never sees it.
*/
const claim = (layer: Layer, event: PointerEvent): void => {
  if (!isIn(layer, 'boxing', 'marking')) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();
};

/**
The outline follows the pointer: the element under it while picking, the dragged rectangle once a press is past the slop.
*/
const onHover = (layer: Layer, event: PointerEvent): void => {
  claim(layer, event);
  const { down, outline } = layer;
  const at = placeIn(layer.view, event);
  if (
    down &&
    isIn(layer, 'marking') &&
    Math.hypot(at.left - down.left, at.top - down.top) > dragSlop
  ) {
    step(layer, 'move');
  }
  const span =
    down && isIn(layer, 'boxing')
      ? spanOf(down, at)
      : pickable(layer, event)?.getBoundingClientRect();
  outline.hidden = span === undefined;
  if (span !== undefined) {
    stretch(layer, outline, [span, { left: span.right, top: span.bottom }]);
  }
};

/**
A press while picking marks where a click or a box begins. One outside a compose with no words in it cancels it; a compose holding words stays, so a stray press loses nothing.
*/
const onPress = (layer: Layer, event: PointerEvent): void => {
  const { compose } = layer;
  if (
    compose &&
    !event.composedPath().includes(compose.popover) &&
    compose.area.value.trim() === ''
  ) {
    step(layer, 'cancel');
  }
  const target = isIn(layer, 'picking') ? pickable(layer, event) : undefined;
  if (!target) {
    return;
  }
  layer.down = { ...placeIn(layer.view, event), target };
  step(layer, 'press');
  claim(layer, event);
};

/**
The click that follows a drag's release is swallowed, once: it is no pick, and the page never sees it.
*/
const swallow = ({ view }: Layer): void => {
  const once = new AbortController();
  view.document.addEventListener(
    'click',
    (click) => {
      click.preventDefault();
      click.stopPropagation();
    },
    { capture: true, once: true, signal: once.signal },
  );
  setTimeout(() => {
    once.abort();
  }, 0);
};

/**
The release of a drag aims a box, on the smallest element that holds it, asking that element for its state at the release; the box is painted as it is now, its image joining compose when it lands.
*/
const onRelease = (layer: Layer, event: PointerEvent): void => {
  claim(layer, event);
  if (!layer.down || !isIn(layer, 'boxing')) {
    return;
  }
  const at = placeIn(layer.view, event);
  const span = spanOf(layer.down, at);
  const holder = holding(layer.down.target, span);
  const rect = rectOf(span);
  swallow(layer);
  const compose = aimAt(
    layer,
    { ...boxOf(holder, span), selector: contextOf(holder).selector, text: '' },
    { inspect: inspectOf(holder, pointOf(holder, at), rect) },
  );
  void capture(layer, compose, rect);
};

/**
A click while picking aims a point, at its place on the element under it, asking the element for its state there; the page never sees the click.
*/
const onPick = (layer: Layer, event: MouseEvent): void => {
  const target = pickable(layer, event);
  if (!target) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  const point = pointOf(target, placeIn(layer.view, event));
  aimAt(
    layer,
    { ...point, selector: contextOf(target).selector, text: '' },
    { inspect: inspectOf(target, point) },
  );
};

/**
Hear the keys and the pointer, ahead of the page's own listeners, in the page and, framed, in the element's own document around it, until the view's `signal` aborts: only an element of the page is picked.
*/
const watch = (layer: Layer): void => {
  const options = { capture: true, signal: layer.view.signal };
  for (const page of documentsOf(layer.view)) {
    page.addEventListener(
      'click',
      (event) => {
        onPick(layer, event);
      },
      options,
    );
    page.addEventListener(
      'keydown',
      (event) => {
        onKey(layer, event);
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
      'pointermove',
      (event) => {
        onHover(layer, event);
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
  }
};

/**
Follow the page and the element for one page load: hollow pins placed again as the layout moves, a sent one gone and the composed one numbered again on each of the page's `threads`; when the view's `signal` aborts the page gets its cursor back and all of it goes, the draft staying in the tab.
*/
const listen = (layer: Layer): void => {
  const { link, view } = layer;
  follow(view, () => {
    place(layer);
  });
  link.addEventListener(
    'threads',
    () => {
      settle(layer);
      renumber(layer, layer.compose?.pin);
    },
    { signal: view.signal },
  );
  view.signal.addEventListener('abort', () => {
    uncross(layer);
    layer.box.remove();
  });
};

/**
A draft the tab kept for this page, its element still there, opens compose again with its words, its image and its inspect; the page is not asked again.
*/
const restore = (layer: Layer): void => {
  const kept = recall(layer);
  if (!kept || !resolve(kept.selector, layer.view.document)) {
    return;
  }
  // read before `enter`, whose close forgets them
  const attached = recallAttached(layer);
  enter(layer);
  aimAt(layer, kept, attached);
};

/**
The outline of what the pointer aims at, hidden until it aims at something.
*/
const outlineOf = (): HTMLElement => {
  const outline = document.createElement('div');
  Object.assign(outline, { hidden: true });
  Object.assign(outline.dataset, { outline: 'true' });
  return outline;
};

/**
Put the picker on `link`, in its shadow `root`, for the page the element shows now, its `view`: all of it ends when the view's `signal` aborts, as the frame loads the next page or the element leaves the document. Compose opens again on the draft the tab kept for the page.
*/
const picker = (link: HudLink, root: ShadowRoot): Picker => {
  const layer: Layer = {
    box: document.createElement('div'),
    compose: undefined,
    down: undefined,
    link,
    mode: 'idle',
    outline: outlineOf(),
    page: undefined,
    placed: new Map(),
    root,
    sent: new Map(),
    view: link.view,
  };
  layer.box.id = 'picker';
  layer.box.append(layer.outline);
  root.append(layer.box);
  watch(layer);
  listen(layer);
  restore(layer);
  return {
    compose: (element, point): void => {
      composeAt(layer, element, point ?? centre);
    },
    pick: (): void => {
      enter(layer);
    },
  };
};

export { type Mode, type Picker, type Step, modes, picker };
