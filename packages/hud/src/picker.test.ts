import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test';
import type { HudLink as Link } from './link.js';

GlobalRegistrator.register({ url: 'http://localhost/' });
const { boxOf, holding } = await import('./anchor.js');
const { contextOf } = await import('./context.js');
const { mount } = await import('./link.js');
const { modes } = await import('./picker.js');
const { dragSlop } = await import('./pins.js');

/**
The server, reduced to what the picker needs: the socket the element last opened, which the test speaks on, and each write it posted, answered with `status`.
*/
const wire: {
  posted: Record<string, unknown>[];
  said: (write: Record<string, unknown>) => void;
  socket: EventTarget;
  status: number;
} = {
  posted: [],
  // what the server sends within a write, before it answers: nothing, unless a test says
  said: (): void => undefined,
  socket: new EventTarget(),
  status: 204,
};
const parse: (text: string) => Record<string, unknown> = JSON.parse;
class Socket extends EventTarget {
  public constructor() {
    super();
    wire.socket = this;
  }

  public close(): void {
    this.dispatchEvent(new Event('shut'));
  }
}
Object.assign(globalThis, {
  WebSocket: Socket,
  fetch: async (_url: URL, { body }: { body: string }): Promise<Response> => {
    wire.posted.push(parse(body));
    wire.said(parse(body));
    await Promise.resolve();
    return new Response(null, { status: wire.status });
  },
});

const fixture = `<h1 id="top">Title</h1>
  <main><p>one</p><section><b>deep</b></section><input /><i contenteditable="true">free</i></main>`;
const draftKey = 'hud:compose:/';

afterAll(async () => {
  document.body.replaceChildren();
  await GlobalRegistrator.unregister();
});
beforeEach(() => {
  wire.posted = [];
  wire.said = (): void => undefined;
  wire.status = 204;
  sessionStorage.clear();
  document.documentElement.removeAttribute('style');
  const parser = new DOMParser();
  document.body.replaceChildren(...parser.parseFromString(fixture, 'text/html').body.childNodes);
});

const query = (selector: string): HTMLElement => document.querySelector<HTMLElement>(selector)!;
const box = (element: Element, rect: DOMRect): void => {
  element.getBoundingClientRect = (): DOMRect => rect;
};
const frame = async (): Promise<void> => {
  await new Promise((done) => {
    setTimeout(done, 20);
  });
};
// as the browser's own pointer and key events are: up the tree, out of a shadow root, and preventable
const crossing = { bubbles: true, cancelable: true, composed: true };
const pointer = (type: string, element: EventTarget, [clientX, clientY] = [0, 0]): Event => {
  const event = new PointerEvent(type, { ...crossing, clientX, clientY });
  element.dispatchEvent(event);
  return event;
};
const click = (element: EventTarget, [clientX, clientY] = [0, 0]): Event => {
  const event = new MouseEvent('click', { ...crossing, clientX, clientY });
  element.dispatchEvent(event);
  return event;
};
const key = (
  name: string,
  { on = document, ...more }: KeyboardEventInit & { on?: EventTarget } = {},
): Event => {
  const event = new KeyboardEvent('keydown', { ...crossing, key: name, ...more });
  on.dispatchEvent(event);
  return event;
};

/**
A thread on `selector` as the server sends one: open, waiting on the agent.
*/
const thread = (id: string, selector: string, more: object = {}): object => ({
  context: { label: '', selector, tag: '' },
  id,
  messages: [{ at: '2020-01-01T00:00:00.000Z' }],
  read: false,
  status: 'open',
  turn: 'agent',
  ...more,
});

const say = (message: unknown): void => {
  wire.socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
};

/**
hud on the page, its server's first frame `threads`.
*/
const start = (...threads: object[]): Link => {
  const element = mount({ server: 'ws://localhost/hud' });
  say(threads);
  return element;
};

const find = (element: Link, selector: string): HTMLElement | null =>
  element.shadowRoot!.querySelector<HTMLElement>(selector);
const popoverOf = (element: Link): HTMLElement | null => find(element, '#compose');
const areaOf = (element: Link): HTMLTextAreaElement =>
  element.shadowRoot!.querySelector<HTMLTextAreaElement>('#compose textarea')!;
const hollows = (element: Link): HTMLButtonElement[] => [
  ...element.shadowRoot!.querySelectorAll<HTMLButtonElement>('#picker button'),
];
const at = ({ hidden, style }: HTMLElement): unknown =>
  hidden === false ? [style.left, style.top] : 'unplaced';
const sized = ({ hidden, style }: HTMLElement): unknown =>
  hidden === false ? [style.left, style.top, style.width, style.height] : 'hidden';
const data = (element: Element, name: string): string | null =>
  element.getAttribute(`data-${name}`);
const cursor = (): string[] => {
  const { style } = document.documentElement;
  return [style.cursor, style.userSelect];
};
const type = (element: Link, text: string): void => {
  const area = areaOf(element);
  area.value = text;
  area.dispatchEvent(new Event('input'));
};
const kept = (): unknown => JSON.parse(sessionStorage.getItem(draftKey) ?? 'null');

test('`c` turns the picker on and `c` or Escape off again: while it is on the page has a crosshair cursor and no text selection, and gets its own back after', () => {
  Object.assign(document.documentElement.style, { cursor: 'help', userSelect: 'text' });
  start();
  key('c');
  expect(cursor()).toEqual(['crosshair', 'none']);
  key('c');
  expect(cursor()).toEqual(['help', 'text']);
  key('c');
  key('Escape');
  expect(cursor()).toEqual(['help', 'text']);
});

test('a `c` with a modifier, one held down, or one typed into a field, a select or editable text is not the picker', () => {
  start();
  key('c', { altKey: true });
  key('c', { ctrlKey: true });
  key('c', { metaKey: true });
  key('c', { repeat: true });
  key('c', { on: query('input') });
  key('c', { on: query('i') });
  key('x');
  expect(cursor()).toEqual(['', '']);
  key('c', { on: query('h1') });
  expect(cursor()).toEqual(['crosshair', 'none']);
});

test('the picker is one table of modes: idle, picking, marking while a press is held, boxing once it is dragged, composing; a cancel or a send returns it to idle', () => {
  expect(modes).toEqual({
    boxing: { aim: 'composing' },
    composing: { cancel: 'idle', pick: 'picking', send: 'idle' },
    idle: { pick: 'picking' },
    marking: { aim: 'composing', move: 'boxing' },
    picking: { cancel: 'idle', pick: 'idle', press: 'marking' },
  });
});

test('while picking, the element under the pointer is outlined, drawn by hud over it; the pointer on hud itself outlines nothing, and none is left when the picker ends', () => {
  box(query('h1'), new DOMRect(10, 100, 200, 40));
  const element = start(thread('a', '#top'));
  const outline = find(element, '[data-outline]')!;
  pointer('pointermove', query('h1'));
  expect(sized(outline)).toBe('hidden');
  key('c');
  pointer('pointermove', query('h1'));
  expect(sized(outline)).toEqual(['10px', '100px', '200px', '40px']);
  pointer('pointermove', find(element, '#pins button')!);
  expect(sized(outline)).toBe('hidden');
  pointer('pointermove', query('h1'));
  key('Escape');
  expect(sized(outline)).toBe('hidden');
});

test('a click while picking aims a point comment at its place on the element, a percent of its box, and the page never sees the click; compose opens there and the picker ends', () => {
  const seen: string[] = [];
  const heading = query('h1');
  box(heading, new DOMRect(0, 100, 200, 40));
  heading.addEventListener('click', ({ type: name }) => {
    seen.push(name);
  });
  const element = start();
  key('c');
  pointer('pointerdown', heading, [50, 110]);
  pointer('pointerup', heading, [50, 110]);
  const event = click(heading, [50, 110]);
  expect([seen, event.defaultPrevented, cursor()]).toEqual([[], true, ['', '']]);
  expect(kept()).toEqual({ left: 25, selector: '#top', text: '', top: 25 });
  expect(hollows(element).map((pin) => at(pin))).toEqual([['50px', '110px']]);
  // compose is no picker: the next click is the page's own
  click(heading);
  expect([seen, hollows(element).length]).toEqual([['click'], 1]);
});

test('a click with no press before it, a script’s, aims a point too; a click on hud itself, or with the picker off, aims nothing', () => {
  const element = start(thread('a', '#top'));
  click(query('h1'));
  key('c');
  click(find(element, '#pins button')!);
  expect([popoverOf(element), cursor()]).toEqual([null, ['crosshair', 'none']]);
  click(query('h1'));
  expect(popoverOf(element)).not.toBeNull();
});

test('compose is a hollow pin, numbered as the next open thread of the page, and a popover beside it holding the focus: a box for the words and the line “enter to send · esc to cancel”', () => {
  box(query('h1'), new DOMRect(0, 100, 200, 40));
  const element = start(thread('a', 'p'), thread('r', '#top', { status: 'resolved' }));
  element.compose(query('h1'), { left: 25, top: 25 });
  const [pin] = hollows(element);
  const popover = popoverOf(element)!;
  expect([pin!.getAttribute('aria-label'), pin!.tabIndex, at(pin!)]).toEqual([
    'new thread 2',
    -1,
    ['50px', '110px'],
  ]);
  expect([at(popover), data(popover, 'side')]).toEqual([['73px', '93px'], 'right']);
  expect([areaOf(element).placeholder, popover.querySelector('small')!.textContent]).toEqual([
    'comment',
    'enter to send · esc to cancel',
  ]);
  expect(element.shadowRoot!.activeElement).toBe(areaOf(element));
  // the page's threads change under it: the hollow pin is numbered again
  say(thread('b', '#top'));
  expect(pin!.getAttribute('aria-label')).toBe('new thread 3');
});

test('the popover stays inside the viewport and follows the page as pins do: left of its pin where the right has no room, held off the edges, and where it was while its pin is unplaced', async () => {
  const heading = query('h1');
  const moved = async (rect: DOMRect): Promise<unknown> => {
    box(heading, rect);
    dispatchEvent(new Event('resize'));
    await frame();
    const popover = popoverOf(mount())!;
    return [at(popover), data(popover, 'side')];
  };
  const element = start();
  element.compose(heading, { left: 0, top: 0 });
  box(popoverOf(element)!, new DOMRect(0, 0, 268, 100));
  expect(await moved(new DOMRect(innerWidth - 100, 200, 10, 10))).toEqual([
    [`${innerWidth - 100 - 23 - 268}px`, '183px'],
    'left',
  ]);
  expect(await moved(new DOMRect(300, innerHeight - 20, 10, 10))).toEqual([
    ['323px', `${innerHeight - 8 - 100}px`],
    'none',
  ]);
  expect(await moved(new DOMRect(300, 5, 10, 10))).toEqual([['323px', '8px'], 'none']);
  // wider than the viewport has room for on either side: its left edge is the one kept in
  box(popoverOf(element)!, new DOMRect(0, 0, innerWidth, 100));
  expect(await moved(new DOMRect(100, 5, 10, 10))).toEqual([['8px', '8px'], 'none']);
  query('h1').style.display = 'none';
  expect(await moved(new DOMRect(300, 300, 10, 10))).toEqual([['8px', '8px'], 'none']);
  expect(at(hollows(element)[0]!)).toBe('unplaced');
});

test('a press dragged past the slop draws a box, outlined as it grows; released, the box is aimed at the smallest element holding it, its place and size a percent of that element, and the hollow pin stands at its far corner with a dashed frame', () => {
  const [deep, section] = [query('b'), query('section')];
  box(deep, new DOMRect(0, 100, 50, 20));
  box(section, new DOMRect(0, 100, 200, 100));
  const element = start();
  const outline = find(element, '[data-outline]')!;
  key('c');
  pointer('pointerdown', deep, [10, 110]);
  pointer('pointermove', deep, [10, 110 + dragSlop]);
  expect(sized(outline)).toEqual(['0px', '100px', '50px', '20px']);
  pointer('pointermove', document, [150, 190]);
  expect(sized(outline)).toEqual(['10px', '110px', '140px', '80px']);
  pointer('pointerup', document, [150, 190]);
  expect([sized(outline), cursor()]).toEqual(['hidden', ['', '']]);
  expect(kept()).toEqual({
    height: 80,
    left: 5,
    selector: 'section',
    text: '',
    top: 10,
    width: 70,
  });
  expect(at(hollows(element)[0]!)).toEqual(['150px', '190px']);
  expect(sized(find(element, '[data-frame]')!)).toEqual(['10px', '110px', '140px', '80px']);
});

test('a box is drawn from any corner, and the click that follows its drag is swallowed, once: no pick, and the page never sees it', async () => {
  const seen: string[] = [];
  const section = query('section');
  box(section, new DOMRect(0, 100, 200, 100));
  document.addEventListener('click', ({ type: name }) => {
    seen.push(name);
  });
  const element = start();
  key('c');
  pointer('pointerdown', section, [150, 190]);
  pointer('pointermove', document, [10, 110]);
  pointer('pointerup', document, [10, 110]);
  const event = click(section, [10, 110]);
  expect([seen, event.defaultPrevented, hollows(element).length]).toEqual([[], true, 1]);
  expect(kept()).toMatchObject({ height: 80, left: 5, top: 10, width: 70 });
  await frame();
  click(section);
  expect(seen).toEqual(['click']);
});

test('a press held while aiming is hud’s alone: the page sees neither it nor its moves and release, and one that stays inside the slop is a click', () => {
  const seen: string[] = [];
  const heading = query('h1');
  box(heading, new DOMRect(0, 100, 200, 40));
  for (const name of ['pointerdown', 'pointermove', 'pointerup']) {
    heading.addEventListener(name, () => {
      seen.push(name);
    });
  }
  const element = start();
  pointer('pointerdown', heading);
  key('c');
  pointer('pointermove', heading);
  const down = pointer('pointerdown', heading, [100, 120]);
  pointer('pointermove', heading, [100 + dragSlop, 120]);
  const up = pointer('pointerup', heading, [100 + dragSlop, 120]);
  expect([seen, down.defaultPrevented, up.defaultPrevented, popoverOf(element)]).toEqual([
    ['pointerdown', 'pointermove'],
    true,
    true,
    null,
  ]);
  click(heading, [100, 120]);
  expect(kept()).toEqual({ left: 50, selector: '#top', text: '', top: 50 });
});

test('Enter sends the words with `open`, the point or the box posted with them; Shift+Enter is a new line, and no words send nothing', async () => {
  const element = start();
  element.compose(query('h1'), { left: 25, top: 75 });
  const area = areaOf(element);
  expect(key('Enter', { on: area }).defaultPrevented).toBe(true);
  type(element, '  why here?  ');
  expect(key('Enter', { on: area, shiftKey: true }).defaultPrevented).toBe(false);
  key('x', { on: area });
  expect(wire.posted).toEqual([]);
  key('Enter', { on: area });
  await frame();
  expect(wire.posted).toEqual([
    {
      action: 'open',
      context: contextOf(query('h1')),
      id: expect.any(String),
      left: 25,
      page: '/',
      text: 'why here?',
      top: 75,
    },
  ]);
  await element.open(query('p'), 'a box', { height: 3, left: 1, top: 2, width: 4 });
  expect(wire.posted[1]).toMatchObject({ height: 3, left: 1, text: 'a box', top: 2, width: 4 });
});

test('a send the server takes closes compose and forgets the draft; the hollow pin stays until the thread of the returned id arrives in `threads`, then goes', async () => {
  const element = start();
  element.compose(query('h1'));
  type(element, 'first');
  key('Enter', { on: areaOf(element) });
  expect(areaOf(element).disabled).toBe(true);
  await frame();
  const [{ id } = {}] = wire.posted;
  expect([popoverOf(element), hollows(element).length, kept()]).toEqual([null, 1, null]);
  // another comment begun and cancelled meanwhile leaves the waiting pin standing
  element.compose(query('p'));
  key('Escape');
  say(thread('other', 'p'));
  expect(hollows(element).length).toBe(1);
  say(thread(String(id), '#top'));
  expect(hollows(element).length).toBe(0);
});

test('a thread the server sends within the write takes its hollow pin with it at once', async () => {
  wire.said = ({ id }): void => {
    say(thread(String(id), '#top'));
  };
  const element = start();
  element.compose(query('h1'));
  type(element, 'first');
  key('Enter', { on: areaOf(element) });
  await frame();
  expect([popoverOf(element), hollows(element).length]).toEqual([null, 0]);
});

test('a send the server refuses, or whose element is gone, leaves the words in the box, marked failed until they change', async () => {
  wire.status = 500;
  const element = start();
  element.compose(query('h1'));
  type(element, 'keep me');
  const area = areaOf(element);
  key('Enter', { on: area });
  await frame();
  expect([area.value, area.disabled, data(area, 'failed'), hollows(element).length]).toEqual([
    'keep me',
    false,
    'true',
    1,
  ]);
  type(element, 'keep me too');
  expect([data(area, 'failed'), kept()]).toEqual([
    'false',
    { left: 50, selector: '#top', text: 'keep me too', top: 50 },
  ]);
  wire.status = 204;
  query('h1').remove();
  key('Enter', { on: area });
  await frame();
  expect([data(area, 'failed'), wire.posted.length]).toEqual(['true', 1]);
});

test('Escape cancels compose, from its box too, and the draft is forgotten; cancelled while its send is out, compose is gone when the answer lands', async () => {
  const element = start();
  element.compose(query('h1'));
  type(element, 'never mind');
  key('Escape', { on: areaOf(element) });
  expect([popoverOf(element), hollows(element).length, kept()]).toEqual([null, 0, null]);
  element.compose(query('h1'));
  type(element, 'sent, then left');
  key('Enter', { on: areaOf(element) });
  key('Escape');
  await frame();
  expect([popoverOf(element), hollows(element).length, wire.posted.length]).toEqual([null, 0, 1]);
});

test('a press outside a compose with no words in it cancels it; one inside it, or outside a compose holding words, loses nothing', () => {
  const element = start();
  element.compose(query('h1'));
  pointer('pointerdown', areaOf(element));
  expect(popoverOf(element)).not.toBeNull();
  type(element, 'words');
  pointer('pointerdown', query('p'));
  expect(popoverOf(element)).not.toBeNull();
  type(element, '  ');
  pointer('pointerdown', query('p'));
  expect([popoverOf(element), hollows(element).length]).toEqual([null, 0]);
});

test('the draft survives a reload: its aim and its words are kept in the tab by the page’s path, and on connect compose opens again with them if its element is still there', () => {
  box(query('h1'), new DOMRect(0, 100, 200, 40));
  const element = start();
  element.compose(query('h1'), { left: 25, top: 25 });
  type(element, 'half a thought');
  element.remove();
  expect([find(element, '#picker'), kept()]).toEqual([
    null,
    { left: 25, selector: '#top', text: 'half a thought', top: 25 },
  ]);
  document.body.append(element);
  expect([areaOf(element).value, at(hollows(element)[0]!), cursor()]).toEqual([
    'half a thought',
    ['50px', '110px'],
    ['', ''],
  ]);
  element.remove();
  query('h1').remove();
  document.body.append(element);
  expect(popoverOf(element)).toBeNull();
});

test('what the tab kept that is no draft opens nothing: not JSON, not an object, or without a field of its type', () => {
  const element = start();
  const reopened = (value: string): HTMLElement | null => {
    element.remove();
    sessionStorage.setItem(draftKey, value);
    document.body.append(element);
    return popoverOf(element);
  };
  const draft = { left: 1, selector: '#top', text: '', top: 2 };
  expect(
    [
      'not json',
      'null',
      '"#top"',
      JSON.stringify({ ...draft, left: '1' }),
      JSON.stringify({ ...draft, selector: undefined }),
      JSON.stringify({ ...draft, width: '4' }),
    ].map((value) => reopened(value)),
  ).toEqual([null, null, null, null, null, null]);
  expect(reopened(JSON.stringify({ ...draft, height: 3, width: 4 }))).not.toBeNull();
});

test('`pick()` enters the picker, as `c` does, and already picking it stays; from compose it leaves the comment for the picker', () => {
  const element = start();
  element.pick();
  element.pick();
  expect(cursor()).toEqual(['crosshair', 'none']);
  click(query('h1'));
  element.pick();
  expect([popoverOf(element), cursor()]).toEqual([null, ['crosshair', 'none']]);
});

test('`compose(element, point)` aims a point comment at the element, its centre without a point, and opens compose there, picking or not, the selected thread closed (㉕); on an element an open thread of the page is anchored on, that thread is `selected` instead', () => {
  const element = start(thread('a', '#top'), thread('r', 'main > p', { status: 'resolved' }), {
    id: 'no element named',
  });
  element.compose(query('h1'));
  expect([element.selected, popoverOf(element)]).toEqual(['a', null]);
  element.pick();
  element.compose(query('p'));
  expect([kept(), cursor(), element.selected]).toEqual([
    { left: 50, selector: 'p', text: '', top: 50 },
    ['', ''],
    undefined,
  ]);
});

test('`compose` ignores an element of hud’s own or out of the document, and any while a comment is being composed or the element itself is out of the document', () => {
  const element = start(thread('a', '#top'));
  element.compose(element);
  element.compose(find(element, '#pins button')!);
  element.compose(document.createElement('p'));
  expect(popoverOf(element)).toBeNull();
  element.compose(query('p'));
  element.compose(query('section'));
  expect(kept()).toMatchObject({ selector: 'p' });
  key('Escape');
  element.remove();
  element.compose(query('p'));
  element.pick();
  expect([kept(), cursor()]).toEqual([null, ['', '']]);
});

test('leaving the document ends the picker: the page gets its cursor back, and neither a key nor a click reaches it after', () => {
  const element = start();
  key('c');
  element.remove();
  expect([cursor(), find(element, '#picker')]).toEqual([['', ''], null]);
  key('c');
  click(query('h1'));
  expect([cursor(), kept()]).toEqual([['', ''], null]);
});

// what a test listens to on the page, until it is silenced or the test ends
const listening: AbortController[] = [];
const silence = (): void => {
  for (const each of listening.splice(0)) {
    each.abort();
  }
};
afterEach(silence);

/**
Listen for `hud:context` on `target` until the test's end, attaching `state` and keeping each detail asked.
*/
const answering = (
  target: HTMLElement,
  state: Record<string, unknown>,
  asked: unknown[] = [],
): unknown[] => {
  const ending = new AbortController();
  listening.push(ending);
  target.addEventListener(
    'hud:context',
    ({ detail }) => {
      asked.push({ point: detail.point, rect: detail.rect });
      detail.attach(state);
    },
    { signal: ending.signal },
  );
  return asked;
};
/**
Give the tab's storage its own `setItem`: a full one, or the real one back.
*/
const store = (setItem: Storage['setItem']): void => {
  Object.defineProperty(sessionStorage, 'setItem', { configurable: true, value: setItem });
};
const keptOf = (kind: string): string | null => sessionStorage.getItem(`hud:${kind}:/`);
const pictureOf = (element: Link): HTMLImageElement =>
  element.shadowRoot!.querySelector<HTMLImageElement>('#compose img')!;
const png = 'data:image/png;base64,AA==';

/**
Drag a box across `section`, laid out at (0, 100) and 200 × 100, from (10, 110) to (150, 190).
*/
const drag = (): void => {
  const section = query('section');
  box(section, new DOMRect(0, 100, 200, 100));
  key('c');
  pointer('pointerdown', section, [10, 110]);
  pointer('pointermove', document, [150, 190]);
  pointer('pointerup', document, [150, 190]);
};

test('a comment aimed by a click, a box or `compose()` asks its element what it knows: a `hud:context` there, bubbling and composed, with the viewport point and a box’s rect; listeners `attach` synchronously, several shallow-merge, and the state is kept in the tab with the draft and sent as `inspect`', async () => {
  const heading = query('h1');
  box(heading, new DOMRect(0, 100, 200, 40));
  const asked = answering(heading, { alpha: 1, shared: 'h1' });
  answering(document.documentElement, { beta: 2, shared: 'document' });
  const element = start();
  key('c');
  click(heading, [50, 110]);
  const merged = { alpha: 1, beta: 2, shared: 'document' };
  expect([asked, JSON.parse(keptOf('inspect')!)]).toEqual([
    [{ point: { left: 50, top: 110 }, rect: undefined }],
    merged,
  ]);
  type(element, 'why');
  key('Enter', { on: areaOf(element) });
  await frame();
  expect(wire.posted[0]).toMatchObject({ inspect: merged, left: 25, top: 25 });
  const boxed = answering(query('section'), { boxed: true }, []);
  drag();
  expect([boxed, JSON.parse(keptOf('inspect')!)]).toEqual([
    [{ point: { left: 150, top: 190 }, rect: { height: 80, left: 10, top: 110, width: 140 } }],
    { beta: 2, boxed: true, shared: 'document' },
  ]);
  key('Escape');
  const plain = answering(query('p'), {}, []);
  box(query('p'), new DOMRect(0, 0, 100, 20));
  element.compose(query('p'), { left: 25, top: 50 });
  expect([plain, JSON.parse(keptOf('inspect')!)]).toEqual([
    [{ point: { left: 25, top: 10 }, rect: undefined }],
    { beta: 2, shared: 'document' },
  ]);
  // with no listener attaching anything there is no inspect, kept or sent
  silence();
  key('Escape');
  element.compose(query('p'));
  type(element, 'bare');
  key('Enter', { on: areaOf(element) });
  await frame();
  expect(keptOf('inspect')).toBeNull();
  expect(wire.posted.at(-1)).not.toHaveProperty('inspect');
});

test('a box is painted as it is released, by the element’s `shoot`, its viewport rect: the image shows above the words, is kept in the tab beside the draft and sent as `image`; a point comment has none', async () => {
  const shot: unknown[] = [];
  const element = start();
  element.shoot = async (rect): Promise<string> => {
    shot.push(rect);
    await Promise.resolve();
    return png;
  };
  drag();
  expect([shot, pictureOf(element).hidden]).toEqual([
    [{ height: 80, left: 10, top: 110, width: 140 }],
    true,
  ]);
  await frame();
  const picture = pictureOf(element);
  expect([picture.hidden, picture.src, picture.alt, keptOf('image')]).toEqual([
    false,
    png,
    'screenshot of the box',
    png,
  ]);
  expect(popoverOf(element)!.firstElementChild).toBe(picture);
  type(element, 'this box');
  key('Enter', { on: areaOf(element) });
  await frame();
  expect(wire.posted[0]).toMatchObject({ height: 80, image: png, width: 70 });
  expect(keptOf('image')).toBeNull();
  element.compose(query('h1'));
  type(element, 'a point');
  key('Enter', { on: areaOf(element) });
  await frame();
  expect(shot).toHaveLength(1);
  expect(wire.posted[1]).not.toHaveProperty('image');
});

test('a paint that fails, or lands after its compose has closed, adds nothing', async () => {
  const element = start();
  element.shoot = async (): Promise<string> => {
    await Promise.resolve();
    throw new Error('tainted');
  };
  drag();
  await frame();
  expect([pictureOf(element).hidden, keptOf('image')]).toEqual([true, null]);
  key('Escape');
  const late = Promise.withResolvers<string>();
  element.shoot = async (): Promise<string> => {
    const image = await late.promise;
    return image;
  };
  drag();
  key('Escape');
  late.resolve(png);
  await frame();
  expect([popoverOf(element), keptOf('image')]).toEqual([null, null]);
});

test('the image and the inspect survive a reload with the draft and are sent after it, the page not asked again; one too big for the tab rides this load only, and a kept inspect that is no JSON object is dropped', async () => {
  answering(query('section'), { camera: 2 });
  const element = start();
  element.shoot = async (): Promise<string> => {
    await Promise.resolve();
    return png;
  };
  drag();
  await frame();
  type(element, 'kept');
  element.remove();
  const asked = answering(query('section'), {}, []);
  document.body.append(element);
  expect([pictureOf(element).src, areaOf(element).value, asked]).toEqual([png, 'kept', []]);
  key('Enter', { on: areaOf(element) });
  await frame();
  expect(wire.posted[0]).toMatchObject({ image: png, inspect: { camera: 2 }, text: 'kept' });
  // the tab's storage is full: the draft is kept, what rides beside it only on this load
  const setItem = sessionStorage.setItem.bind(sessionStorage);
  store((name, value) => {
    if (name !== draftKey) {
      throw new Error('quota');
    }
    setItem(name, value);
  });
  drag();
  await frame();
  store(setItem);
  expect([pictureOf(element).hidden, keptOf('image'), keptOf('inspect')]).toEqual([
    false,
    null,
    null,
  ]);
  key('Escape');
  element.remove();
  sessionStorage.setItem(
    draftKey,
    JSON.stringify({ left: 1, selector: '#top', text: 'x', top: 2 }),
  );
  sessionStorage.setItem('hud:inspect:/', '[1]');
  document.body.append(element);
  key('Enter', { on: areaOf(element) });
  await frame();
  expect(wire.posted.at(-1)).not.toHaveProperty('inspect');
});

test('a box is a rectangle’s place and size on an element, each a percent of it, clamped, to a hundredth; its holder is the smallest element at or above the pressed one that holds it', () => {
  const [deep, section] = [query('b'), query('section')];
  box(deep, new DOMRect(0, 0, 30, 30));
  box(section, new DOMRect(0, 0, 300, 300));
  expect(boxOf(section, { bottom: 400, left: 100, right: 200, top: -10 })).toEqual({
    height: 100,
    left: 33.33,
    top: 0,
    width: 33.34,
  });
  expect(holding(deep, { bottom: 20, left: 10, right: 20, top: 10 })).toBe(deep);
  expect(holding(deep, { bottom: 200, left: 10, right: 20, top: 10 })).toBe(section);
  expect(holding(deep, { bottom: 900, left: 10, right: 20, top: 10 })).toBe(
    document.documentElement,
  );
});
