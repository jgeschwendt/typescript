import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { afterAll, afterEach, beforeEach, expect, jest, spyOn, test } from 'bun:test';
import type { HudLink as Link } from './link.js';

GlobalRegistrator.register({ url: 'http://localhost/' });
const { isClipped, nearest, placeOf, pointOf, resolve } = await import('./anchor.js');
const { contextOf } = await import('./context.js');
const { glyph } = await import('./glyph.js');
const { mount } = await import('./link.js');
const { dragSlop, grips, looks, settleTime } = await import('./pins.js');
const { css } = await import('./style.js');

/**
The server, reduced to what the pins need: the socket the element last opened, which the test speaks on, and each write it posted, answered with `status`.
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
  <main><p>one</p><p>two</p><section style="overflow-x: auto"><b>deep</b></section><p style="display: none">hid</p></main>`;

afterAll(async () => {
  document.body.replaceChildren();
  await GlobalRegistrator.unregister();
});
beforeEach(() => {
  wire.posted = [];
  wire.said = (): void => undefined;
  wire.status = 204;
  const parser = new DOMParser();
  document.body.replaceChildren(...parser.parseFromString(fixture, 'text/html').body.childNodes);
});
afterEach(() => {
  jest.useRealTimers();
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
const pointer = (type: string, element: EventTarget, [clientX, clientY] = [0, 0]): void => {
  element.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX, clientY }));
};

/**
A thread on `selector` as the server sends one: waiting on the agent, unread, born before any test ran.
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

const pinsOf = (element: Link): HTMLButtonElement[] => [
  ...element.shadowRoot!.querySelectorAll<HTMLButtonElement>('#pins button'),
];
const framesOf = (element: Link): unknown[] =>
  [...element.shadowRoot!.querySelectorAll<HTMLElement>('#pins [data-frame]')].map(
    ({ hidden, style }) =>
      hidden === false ? [style.left, style.top, style.width, style.height] : 'hidden',
  );
const ringOf = (element: Link, name: string): HTMLElement =>
  element.shadowRoot!.querySelector<HTMLElement>(`[data-ring="${CSS.escape(name)}"]`)!;
const at = ({ hidden, style }: HTMLElement): unknown =>
  hidden === false ? [style.left, style.top] : 'unplaced';
const data = (element: Element, name: string): string | null =>
  element.getAttribute(`data-${name}`);
const label = (button: Element): string | null => data(button, 'label');
const size = (image: SVGSVGElement): unknown[] =>
  ['viewBox', 'width', 'height'].map((name) => image.getAttribute(name));
const paths = (image: SVGSVGElement): (string | null)[] =>
  [...image.querySelectorAll('path')].map((path) => path.getAttribute('d'));
const found = (context: { heading?: string; label: string; tag: string }): string | undefined =>
  nearest(context)?.outerHTML.slice(0, 12);

test("each thread of the page has a pin at its point on its element, a percent of the box from its left and its top; without a point, at the element's centre", () => {
  box(query('h1'), new DOMRect(0, 100, 200, 40));
  const element = start(thread('a', '#top', { left: 25, top: 75 }), thread('b', '#top'));
  expect(pinsOf(element).map((pin) => at(pin))).toEqual([
    ['50px', '130px'],
    ['100px', '120px'],
  ]);
});

test("a thread on a box has its pin at the box's far corner and the box framed in dashes under it, following the page; a point has no frame, an unplaced box none shown, and a thread gone leaves none", async () => {
  const heading = query('h1');
  box(heading, new DOMRect(0, 100, 200, 40));
  const boxed = thread('a', '#top', { height: 50, left: 10, top: 25, width: 40 });
  const element = start(boxed, thread('b', '#top'));
  expect(pinsOf(element).map((pin) => at(pin))).toEqual([
    ['100px', '130px'],
    ['100px', '120px'],
  ]);
  expect(framesOf(element)).toEqual([['20px', '110px', '80px', '20px'], 'hidden']);
  box(heading, new DOMRect(100, 100, 200, 40));
  dispatchEvent(new Event('resize'));
  await frame();
  expect(framesOf(element)).toEqual([['120px', '110px', '80px', '20px'], 'hidden']);
  heading.style.display = 'none';
  await frame();
  expect(framesOf(element)).toEqual(['hidden', 'hidden']);
  say([thread('b', '#top')]);
  expect(framesOf(element)).toEqual(['hidden']);
});

test("a box's pin dragged to another element re-pins its thread at the point under the pointer, as a point's does: the server keeps the box's size, and the pin stands at its far corner from there", () => {
  const target = query('main > p');
  box(target, new DOMRect(100, 100, 200, 100));
  const drop = spyOn(document, 'elementFromPoint').mockReturnValue(target);
  const boxed = { height: 20, width: 10 };
  const element = start(thread('a', '#top', { ...boxed, left: 0, top: 0 }));
  wire.said = ({ context, id, left, top }): void => {
    say(thread(String(id), 'main > p', { ...boxed, context, left, top }));
  };
  const [pin] = pinsOf(element);
  pointer('pointerdown', pin!, [0, 0]);
  pointer('pointermove', document, [150, 150]);
  pointer('pointerup', document, [150, 150]);
  expect(wire.posted).toEqual([
    { action: 'anchor', context: contextOf(target), id: 'a', left: 25, page: '/', top: 50 },
  ]);
  expect(at(pin!)).toEqual(['170px', '170px']);
  drop.mockRestore();
});

test("a pin is numbered by its thread's place among the page's open threads, drawn as outlines so no font loads; a resolved thread's is a check, shown only while `resolved` threads are shown", () => {
  const seen: string[] = [];
  const element = start(
    thread('a', '#top'),
    thread('r', '#top', { status: 'resolved' }),
    { id: 'no element named' },
    thread('b', '#top'),
  );
  element.addEventListener('resolved', ({ type }) => {
    seen.push(type);
  });
  expect(pinsOf(element).map((pin) => label(pin))).toEqual(['1', '3']);
  element.resolved = true;
  element.resolved = true;
  expect(pinsOf(element).map((pin) => label(pin))).toEqual(['1', '3', '✓']);
  expect(pinsOf(element).map((pin) => pin.querySelectorAll('path').length)).toEqual([1, 1, 1]);
  element.resolved = false;
  expect([pinsOf(element).length, seen]).toEqual([2, ['resolved', 'resolved']]);
});

test('glyph draws a number on a shared 10px box, one path per character, its ink centred in an even width', () => {
  expect(size(glyph('7'))).toEqual(['0 0 8 10', '8', '10']);
  expect(size(glyph('12'))).toEqual(['0 0 16 10', '16', '10']);
  expect(paths(glyph('12'))).toEqual([...paths(glyph('1')), ...paths(glyph('2'))]);
  expect([paths(glyph('x')), ...size(glyph('x'))]).toEqual([[], '0 0 0 10', '0', '10']);
});

test('a pin looks as its thread stands: unread or read on the user, the agent, work while a status is in flight, resolved', () => {
  const user = { turn: 'user' };
  const element = start(
    thread('unread', '#top', user),
    thread('read', '#top', { ...user, read: true }),
    thread('agent', '#top'),
    thread('agent read', '#top', { read: true }),
    thread('work', '#top', { activity: 'on it', read: true }),
    thread('status on the user', '#top', { ...user, activity: 'more' }),
    thread('resolved', '#top', { status: 'resolved' }),
  );
  element.resolved = true;
  expect(pinsOf(element).map((pin) => data(pin, 'look'))).toEqual([
    'unread',
    'read',
    'agent',
    'agent',
    'work',
    'unread',
    'resolved',
  ]);
  expect(pinsOf(element)[0]!.getAttribute('aria-label')).toBe('thread 1 · unread');
  expect(looks).toEqual({
    agent: { read: 'agent', unread: 'agent' },
    user: { read: 'read', unread: 'unread' },
  });
});

test('hud is themed by the seven `--hud-*` properties, each with a default', () => {
  const names = ['accent', 'bg', 'danger', 'fg', 'font', 'line', 'muted'];
  expect(names.filter((name) => css.includes(`--${name}: var(--hud-${name}, `))).toEqual(names);
  expect(css.match(/--hud-/gu)).toHaveLength(7);
});

test("a thread whose element is missing, hidden or named by no valid selector is unplaced: no pin, until the page's change shows it, a frame later", async () => {
  const element = start(
    thread('gone', '#later'),
    thread('hidden', 'main > p:nth-of-type(3)'),
    thread('invalid', 'p['),
  );
  expect(pinsOf(element).map((pin) => at(pin))).toEqual(['unplaced', 'unplaced', 'unplaced']);
  query('main').append(Object.assign(document.createElement('i'), { id: 'later' }));
  query('main > p:nth-of-type(3)').style.display = 'block';
  await frame();
  expect(pinsOf(element).map((pin) => at(pin))).toEqual([
    ['0px', '0px'],
    ['0px', '0px'],
    'unplaced',
  ]);
});

test('a pin scrolled out of a box that clips it is unplaced, and placed again a frame after a scroll brings it back', async () => {
  box(query('section'), new DOMRect(0, 0, 100, 100));
  box(query('b'), new DOMRect(0, 200, 10, 10));
  const element = start(thread('a', 'b'));
  expect(at(pinsOf(element)[0]!)).toBe('unplaced');
  box(query('b'), new DOMRect(0, 50, 10, 10));
  query('section').dispatchEvent(new Event('scroll'));
  await frame();
  expect(at(pinsOf(element)[0]!)).toEqual(['5px', '55px']);
  expect(isClipped(query('h1'), { left: 9, top: 9 })).toBe(false);
});

test('pins follow the page: a resize places them again a frame later, once however many changes there were', async () => {
  const element = start(thread('a', '#top'));
  box(query('h1'), new DOMRect(10, 10, 20, 20));
  dispatchEvent(new Event('resize'));
  dispatchEvent(new Event('resize'));
  expect(at(pinsOf(element)[0]!)).toEqual(['0px', '0px']);
  await frame();
  expect(at(pinsOf(element)[0]!)).toEqual(['20px', '20px']);
});

test('a pin is placed against the box hud draws in, wherever the page puts it', () => {
  box(query('h1'), new DOMRect(100, 100, 0, 0));
  const element = start();
  box(element.shadowRoot!.querySelector('#pins')!, new DOMRect(30, 40, 0, 0));
  say(thread('a', '#top'));
  expect(at(pinsOf(element)[0]!)).toEqual(['70px', '60px']);
});

test('a click on a pin selects its thread: `selected` is its id, announced by a `selected` event when it changes, and its pin is marked', () => {
  const seen: (string | undefined)[] = [];
  const element = start(thread('a', '#top'), thread('b', '#top'));
  element.addEventListener('selected', () => {
    seen.push(element.selected);
  });
  const [one, two] = pinsOf(element);
  one!.click();
  expect(pinsOf(element).map((pin) => data(pin, 'selected'))).toEqual(['true', 'false']);
  two!.click();
  element.selected = undefined;
  expect(seen).toEqual(['a', 'b', undefined]);
  expect(pinsOf(element)[0]).toBe(one);
});

test('the pointer on a pin hovers its thread: `hovered` is its id, none once the pointer leaves, announced by a `hovered` event, and its pin is marked', () => {
  const seen: (string | undefined)[] = [];
  const element = start(thread('a', '#top'));
  element.addEventListener('hovered', () => {
    seen.push(element.hovered);
  });
  const [pin] = pinsOf(element);
  pointer('pointerenter', pin!);
  pointer('pointerenter', pin!);
  expect(data(pin!, 'hovered')).toBe('true');
  pointer('pointerleave', pin!);
  expect([data(pin!, 'hovered'), seen]).toEqual(['false', ['a', undefined]]);
});

test("the selected thread's element is outlined and the hovered thread's too, drawn by hud over the element; the hovered outline gives way on the selected element, and an element not shown has none", () => {
  box(query('h1'), new DOMRect(10, 20, 200, 40));
  const element = start(thread('a', '#top'), thread('gone', '#nope'));
  const rings = (): unknown[] =>
    ['hovered', 'selected'].map((name) => {
      const { hidden, style } = ringOf(element, name);
      return hidden === false ? [style.left, style.top, style.width, style.height] : 'none';
    });
  expect(rings()).toEqual(['none', 'none']);
  element.hovered = 'a';
  expect(rings()).toEqual([['10px', '20px', '200px', '40px'], 'none']);
  element.selected = 'a';
  expect(rings()).toEqual(['none', ['10px', '20px', '200px', '40px']]);
  element.selected = 'gone';
  expect(rings()).toEqual([['10px', '20px', '200px', '40px'], 'none']);
  expect(query('h1').getAttribute('style')).toBeNull();
});

test("a pin dragged past the slop follows the pointer and, dropped on an element of the page, re-pins its thread there with `anchor`: the element's context and the point under the pointer", () => {
  const target = query('main > p');
  box(target, new DOMRect(100, 100, 200, 100));
  const drop = spyOn(document, 'elementFromPoint').mockReturnValue(target);
  const element = start(thread('a', '#top'));
  const [pin] = pinsOf(element);
  pointer('pointerdown', pin!, [0, 0]);
  pointer('pointermove', document, [0, dragSlop]);
  expect([data(pin!, 'drag'), at(pin!)]).toEqual(['false', ['0px', '3px']]);
  pointer('pointermove', document, [150, 150]);
  expect([data(pin!, 'drag'), at(pin!)]).toEqual(['true', ['150px', '150px']]);
  pointer('pointerup', document, [150, 175]);
  expect([data(pin!, 'drag'), at(pin!)]).toEqual(['false', ['0px', '0px']]);
  expect(wire.posted).toEqual([
    { action: 'anchor', context: contextOf(target), id: 'a', left: 25, page: '/', top: 75 },
  ]);
  pointer('pointermove', document, [9, 9]);
  expect(at(pin!)).toEqual(['0px', '0px']);
  drop.mockRestore();
});

test('a re-pin asks the element it lands on what it knows, as aiming a comment does: a `hud:context` there at the point’s place in the viewport, whatever is attached sent as `inspect` with the `anchor`, replacing the thread’s', () => {
  const target = query('main > p');
  box(target, new DOMRect(100, 100, 200, 100));
  const asked: unknown[] = [];
  const listening = new AbortController();
  target.addEventListener(
    'hud:context',
    ({ detail }) => {
      asked.push(detail.point);
      detail.attach({ camera: { zoom: 2 } });
    },
    { signal: listening.signal },
  );
  const element = start(thread('a', '#top'));
  void element.anchor('a', target, { left: 25, top: 75 });
  listening.abort();
  void element.anchor('a', target, { left: 50, top: 50 });
  expect(asked).toEqual([{ left: 150, top: 175 }]);
  expect(wire.posted.map(({ inspect }) => inspect)).toEqual([{ camera: { zoom: 2 } }, undefined]);
});

test('a press that travels no further than the slop is no drag, and a pin dropped on hud itself or on nothing re-pins nothing: it returns to its place', () => {
  const drop = spyOn(document, 'elementFromPoint').mockReturnValue(query('h1'));
  const element = start(thread('a', '#top'));
  const [pin] = pinsOf(element);
  const drag = (to: number): void => {
    pointer('pointerdown', pin!);
    pointer('pointermove', document, [to, 0]);
    pointer('pointerup', document, [to, 0]);
  };
  drag(dragSlop);
  drop.mockReturnValue(element);
  drag(9);
  drop.mockReturnValue(null);
  drag(9);
  expect([wire.posted, at(pin!)]).toEqual([[], ['0px', '0px']]);
  drop.mockRestore();
});

test('a second press while a pin is held starts nothing, and a cancelled pointer drops nowhere', () => {
  const drop = spyOn(document, 'elementFromPoint').mockReturnValue(query('h1'));
  const element = start(thread('a', '#top'), thread('b', '#top'));
  const [one, two] = pinsOf(element);
  pointer('pointerdown', one!);
  pointer('pointerdown', two!);
  pointer('pointermove', document, [9, 9]);
  expect([at(one!), at(two!)]).toEqual([
    ['9px', '9px'],
    ['0px', '0px'],
  ]);
  pointer('pointercancel', document, [9, 9]);
  pointer('pointerup', document, [9, 9]);
  expect([wire.posted, at(one!)]).toEqual([[], ['0px', '0px']]);
  expect(grips).toEqual({
    dragging: { drop: 'idle' },
    idle: { press: 'pressed' },
    pressed: { drop: 'idle', pull: 'dragging' },
  });
  drop.mockRestore();
});

test('a re-pin the server refuses changes nothing', async () => {
  wire.status = 409;
  const drop = spyOn(document, 'elementFromPoint').mockReturnValue(query('h1'));
  const element = start(thread('a', 'main > p'));
  pointer('pointerdown', pinsOf(element)[0]!);
  pointer('pointermove', document, [9, 9]);
  pointer('pointerup', document, [9, 9]);
  await frame();
  expect([wire.posted.length, at(pinsOf(element)[0]!)]).toEqual([1, ['0px', '0px']]);
  drop.mockRestore();
});

test("a thread's frame redraws its pin, the same node; a thread gone from the page's state loses its pin", () => {
  box(query('h1'), new DOMRect(0, 0, 100, 100));
  const element = start(thread('a', '#top'), thread('b', '#top'));
  const [one] = pinsOf(element);
  say(thread('a', '#top', { left: 10, top: 10, turn: 'user' }));
  expect(pinsOf(element)[0]).toBe(one);
  expect([at(one!), data(one!, 'look')]).toEqual([['10px', '10px'], 'unread']);
  say([thread('b', '#top')]);
  expect(pinsOf(element).map((pin) => label(pin))).toEqual(['1']);
});

test("once the page has settled, a thread whose selector matches nothing is re-pinned, once, to the element its context names, at the same point: `anchor`, with that element's context", () => {
  jest.useFakeTimers();
  const lost = thread('a', 'main > s', {
    context: { label: 'tw', selector: 'main > s', tag: 'p' },
    left: 20,
    top: 30,
  });
  start(lost);
  jest.advanceTimersByTime(settleTime - 1);
  expect(wire.posted).toEqual([]);
  jest.advanceTimersByTime(1);
  say(lost);
  expect(wire.posted).toEqual([
    {
      action: 'anchor',
      context: contextOf(query('main > p:nth-of-type(2)')),
      id: 'a',
      left: 20,
      page: '/',
      top: 30,
    },
  ]);
});

test('a re-pinned thread has its pin on its new element as soon as it comes back, from a server that sends it within the write too', () => {
  jest.useFakeTimers();
  box(query('main > p'), new DOMRect(0, 0, 100, 100));
  wire.said = (moved): void => {
    say({ ...moved, status: 'open' });
  };
  const context = { label: 'one', selector: 'main > s', tag: 'p' };
  const element = start(thread('a', 'main > s', { context, left: 20, top: 30 }));
  jest.advanceTimersByTime(settleTime);
  expect(at(pinsOf(element)[0]!)).toEqual(['20px', '30px']);
});

test("a tab never re-anchors a thread born after its connection began, one pinned to an element's id, or one whose context names nothing on the page", () => {
  jest.useFakeTimers();
  const context = { label: 'one', tag: 'p' };
  const later = new Date(Date.now() + 1000);
  start(
    thread('born later', 'main > s', {
      context: { ...context, selector: 'main > s' },
      messages: [{ at: later.toISOString() }],
    }),
    thread('by id', '#gone', { context: { ...context, selector: '#gone' } }),
    thread('named nowhere', 'main > s'),
    thread('undated', '#gone > i', {
      context: { ...context, selector: '#gone > i' },
      messages: 'none',
    }),
  );
  jest.advanceTimersByTime(settleTime);
  expect(wire.posted.map(({ id }) => id)).toEqual(['undated']);
});

test("a lost thread's element is found by its context: an element of its tag whose alt, aria-label or text starts with its label; else, under its heading, the section's first visible figure, its first element, or the heading itself", () => {
  const parser = new DOMParser();
  const page = `<h2>Charts</h2><p>intro</p><img alt="a chart"><table style="display: none"></table><figure></figure>
    <h3>Notes</h3><p aria-label="said">note</p><h2>Empty</h2><h2>Text<b>bold</b></h2><i>after</i>`;
  document.body.replaceChildren(...parser.parseFromString(page, 'text/html').body.childNodes);
  expect([
    found({ label: 'a ch', tag: 'img' }),
    found({ label: 'sai', tag: 'p' }),
    found({ label: 'int', tag: 'p' }),
    found({ heading: 'Charts', label: 'gone', tag: 'canvas' }),
    found({ heading: 'Notes', label: '', tag: 'p' }),
    found({ heading: 'Empty', label: '', tag: 'p' }),
    found({ heading: 'Textbold', label: '', tag: '' }),
    found({ heading: 'Nowhere', label: 'gone', tag: 'p' }),
  ]).toEqual([
    '<img alt="a ',
    '<p aria-labe',
    '<p>intro</p>',
    '<img alt="a ',
    '<p aria-labe',
    '<h2>Empty</h',
    '<i>after</i>',
    undefined,
  ]);
});

test("a point is a percent of an element's box from its left and top, clamped to the box, to a hundredth; a selector that is not one names nothing", () => {
  const element = query('h1');
  box(element, new DOMRect(10, 10, 300, 0));
  expect(pointOf(element, { left: 110, top: 99 })).toEqual({ left: 33.33, top: 100 });
  expect(pointOf(element, { left: 0, top: 0 })).toEqual({ left: 0, top: 0 });
  expect(placeOf(element, { left: 50, top: 50 })).toEqual({ left: 160, top: 10 });
  expect([resolve('p['), resolve('#top')]).toEqual([undefined, element]);
});

test('leaving the document takes the pins off and ends what they attached; connected again, the element draws them anew', () => {
  jest.useFakeTimers();
  const lost = thread('a', 'main > s', {
    context: { label: 'one', selector: 'main > s', tag: 'p' },
  });
  const element = start(lost);
  const [pin] = pinsOf(element);
  element.remove();
  expect(element.shadowRoot!.querySelector('#pins')).toBeNull();
  pin!.click();
  jest.advanceTimersByTime(settleTime);
  expect([element.selected, wire.posted]).toEqual([undefined, []]);
  document.body.append(element);
  say([thread('b', '#top')]);
  expect(pinsOf(element).map((each) => label(each))).toEqual(['1']);
  expect([...element.shadowRoot!.children].map(({ id }) => id)).toEqual([
    'pins',
    'picker',
    'panel',
  ]);
});
