import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { afterAll, afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import type { HudLink as Link } from './link.js';

GlobalRegistrator.register({ url: 'http://localhost/' });
const { mount } = await import('./link.js');
const { floats, views } = await import('./panel.js');

/**
The server, reduced to what the panel needs: the socket the element last opened, which the test speaks on; each write it posted, answered with `status`; and the other pages it counts, `pages`, answered with `counted` and each ask kept in `asked`.
*/
const wire: {
  asked: string[];
  counted: number;
  pages: unknown;
  posted: Record<string, unknown>[];
  said: (write: Record<string, unknown>) => void;
  socket: EventTarget;
  status: number;
} = {
  asked: [],
  counted: 200,
  pages: [],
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
  fetch: async (
    url: URL,
    { body, method = 'GET' }: { body?: string; method?: string },
  ): Promise<Response> => {
    await Promise.resolve();
    if (body === undefined) {
      wire.asked.push(`${method} ${url.href}`);
      return Response.json(wire.pages, { status: wire.counted });
    }
    wire.posted.push(parse(body));
    wire.said(parse(body));
    return new Response(null, { status: wire.status });
  },
});

const fixture = `<h1 id="top">Title</h1><main><p id="one">one</p><p id="two">two</p></main>`;

/**
Whether `value` is happy-dom's own handle on the window, which sizes it.
*/
const isSized = (
  value: unknown,
): value is { setViewport: (size: { height: number; width: number }) => void } =>
  typeof value === 'object' && value !== null && 'setViewport' in value;

/**
The window `width` wide and 900 high, as a resize leaves it.
*/
const viewport = (width: number): void => {
  const happy: unknown = Reflect.get(globalThis, 'happyDOM');
  if (isSized(happy)) {
    happy.setViewport({ height: 900, width });
  }
  dispatchEvent(new Event('resize'));
};

/**
The tab shown or hidden, as the browser says it in `visibilityState`.
*/
const visibility = (state: DocumentVisibilityState): void => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
  document.dispatchEvent(new Event('visibilitychange'));
};

afterAll(async () => {
  document.body.replaceChildren();
  await GlobalRegistrator.unregister();
});
beforeEach(() => {
  Object.assign(wire, { asked: [], counted: 200, pages: [], posted: [], status: 204 });
  wire.said = (): void => undefined;
  viewport(1600);
  Reflect.deleteProperty(document, 'visibilityState');
  const parser = new DOMParser();
  document.body.replaceChildren(...parser.parseFromString(fixture, 'text/html').body.childNodes);
});

const now = Date.now();
const minute = 60_000;

/**
A message as the server keeps one, said `ago` minutes back, its words its id.
*/
const said = (author: string, text: string, ago = 0): object => {
  const at = new Date(now - ago * minute);
  return { at: at.toISOString(), author, id: text, text };
};

/**
A thread on `selector` as the server sends one: waiting on the agent, unread, its opening message the user's.
*/
const thread = (id: string, selector: string, more: object = {}): object => ({
  context: { label: '', selector, tag: '' },
  id,
  messages: [said('user', `about ${id}`)],
  read: false,
  status: 'open',
  turn: 'agent',
  ...more,
});

const say = (message: unknown): void => {
  wire.socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
};

const settle = async (): Promise<void> => {
  await new Promise((done) => {
    setTimeout(done, 20);
  });
};

/**
The threads read so far, once the writes in flight have landed.
*/
const reads = async (): Promise<unknown[]> => {
  await settle();
  return wire.posted.filter(({ action }) => action === 'read').map(({ id }) => id);
};

/**
hud on the page, its server's first frame `threads`, the other pages asked for and answered.
*/
const start = async (...threads: object[]): Promise<Link> => {
  const element = mount({ server: 'ws://localhost/hud' });
  say(threads);
  await settle();
  return element;
};

const inside = <Found extends Element = HTMLElement>(element: Link, selector: string): Found[] => [
  ...element.shadowRoot!.querySelectorAll<Found>(selector),
];
const one = (element: Link, selector: string): HTMLElement => inside(element, selector)[0]!;
const field = (element: Link, selector: string): HTMLTextAreaElement =>
  inside<HTMLTextAreaElement>(element, selector)[0]!;
const filterOf = (element: Link): HTMLInputElement =>
  inside<HTMLInputElement>(element, '#rail .chk input')[0]!;
const text = (node: Element | undefined): string => node?.textContent ?? '';
const data = (node: Element, name: string): string | null => node.getAttribute(`data-${name}`);
const cards = (element: Link): string[] =>
  inside(element, '#rail .card .head').map((head) => text(head));
// the first thread's card, and the head a click on it expands
const first = (element: Link): HTMLElement => one(element, '#rail .card[data-id="a"]');
const head = (element: Link, id: string): HTMLElement =>
  one(element, `#rail .card[data-id="${id}"] .head`);
const pin = (element: Link, id: string): HTMLElement =>
  one(element, `#pins button[data-id="${id}"]`);
const popover = (element: Link): HTMLElement => one(element, '#popover');
const button = (scope: Element, words: string): HTMLButtonElement =>
  [...scope.querySelectorAll<HTMLButtonElement>('button')].find((each) => text(each) === words)!;
const key = (target: EventTarget, name: string, more: KeyboardEventInit = {}): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    composed: true,
    key: name,
    ...more,
  });
  target.dispatchEvent(event);
  return event;
};
const box = (element: Element, rect: DOMRect): void => {
  element.getBoundingClientRect = (): DOMRect => rect;
};
/**
What hud did to the page's own layout: its adopted sheets and its root's right margin, which the rail never touches (㉖).
*/
const touched = (): unknown[] => [
  document.adoptedStyleSheets.length,
  getComputedStyle(document.documentElement).marginRight,
];
const untouched = [0, ''];

test('the rail overlays the page, its whole width kept, and lists every thread of it, an unplaced one marked ⌀ unplaced and its number dashed; its head tallies the open threads and those waiting on the user, unread', async () => {
  const element = await start(
    thread('a', '#top', { context: { label: 'Title', selector: '#top', tag: 'h1' } }),
    thread('b', '#gone', { read: false, turn: 'user' }),
    thread('c', '#one', { status: 'resolved' }),
    { id: 'bare', messages: [] },
  );
  // over the page's right edge, its layout untouched: unframed, the rail overlays (㉖)
  expect(touched()).toEqual(untouched);
  expect(cards(element)).toEqual([
    `1agent · •h1 Titlenowyou about a`,
    `2you · unread⌀ unplaced · #gonenowyou about b`,
    `3agent · •⌀ unplaced · no elementnow`,
  ]);
  expect(inside(element, '#rail .num').map((number) => data(number, 'placed'))).toEqual([
    'true',
    'false',
    'false',
  ]);
  expect(text(one(element, '#rail .rbar'))).toBe('hud3 open · 1 unread+Show resolved (1)✕');
});

test("a card says its thread's badge in the panel's words, the agent's status beside a spinner, and its latest message's age and words by its author", async () => {
  const element = await start(
    thread('a', '#top', { messages: [said('agent', 'done', 5)], turn: 'user' }),
    thread('b', '#top', { messages: [said('user', 'hi', 3 * 60)], read: true, turn: 'user' }),
    thread('c', '#top', { messages: [said('user', 'hi', 2 * 24 * 60)], read: true }),
    thread('d', '#top', { activity: 'checking the post', read: true }),
    thread('r', '#top', { status: 'resolved' }),
  );
  element.resolved = true;
  expect(
    inside(element, '#rail .badge').map((badge) => [data(badge, 'look'), text(badge)]),
  ).toEqual([
    ['unread', 'you · unread'],
    ['read', 'you'],
    ['agent', 'agent · read'],
    ['work', '◐ checking the post'],
    ['resolved', '✓ resolved'],
  ]);
  expect(inside(element, '#rail .head > .mut').map((age) => text(age))).toEqual([
    '5m',
    '3h',
    '2d',
    'now',
    'now',
  ]);
  expect(text(one(element, '#rail .cprev'))).toBe('agent done');
  expect(one(element, '#rail .spin').getAttribute('aria-hidden')).toBe('true');
});

test("a card's click expands its thread in the rail, its messages and a reply box, selects it, so its pin is filled and ringed, and brings its element into view; a second click collapses it", async () => {
  const element = await start(thread('a', '#top'), thread('b', '#one'));
  const shown = spyOn(document.querySelector('#top')!, 'scrollIntoView');
  head(element, 'a').click();
  expect([
    element.selected,
    data(first(element), 'open'),
    data(pin(element, 'a'), 'selected'),
  ]).toEqual(['a', 'true', 'true']);
  expect(first(element).querySelectorAll('.msg').length).toBe(1);
  expect(first(element).querySelector('textarea')?.getAttribute('aria-label')).toBe('Reply');
  expect(one(element, '#rail .head').getAttribute('aria-expanded')).toBe('true');
  expect(shown).toHaveBeenCalledWith({ behavior: 'smooth', block: 'nearest' });
  head(element, 'a').click();
  expect([
    element.selected,
    data(first(element), 'open'),
    first(element).querySelector('.rthread'),
  ]).toEqual([undefined, 'false', null]);
});

test('a thread with an `image` shows it at the top of its expanded card and of its popover, fitted to the width, its URL read against the server’s over http; one without has none', async () => {
  const element = await start(
    thread('a', '#top', { image: '/__hud/shot/a.png' }),
    thread('b', '#one', { image: 'data:image/png;base64,AA==' }),
    thread('c', '#two', { image: 5 }),
  );
  const shots = (): [string | null, string | null][] =>
    inside<HTMLImageElement>(element, '.shot').map((image) => [
      image.getAttribute('src'),
      image.previousElementSibling?.className ?? null,
    ]);
  head(element, 'a').click();
  expect(shots()).toEqual([['http://localhost/__hud/shot/a.png', null]]);
  expect(one(element, '.rthread').firstElementChild?.getAttribute('alt')).toBe(
    'screenshot of the box',
  );
  pin(element, 'b').click();
  expect(shots()).toEqual([['data:image/png;base64,AA==', 'bar']]);
  pin(element, 'c').click();
  expect(shots()).toEqual([]);
  head(element, 'c').click();
  expect(shots()).toEqual([]);
});

test('a thread waiting on the user, unread, is marked read once a visible tab shows it, expanded or in a popover: one read per reply, never a second, and a new reply is read again', async () => {
  const waiting = { messages: [said('agent', 'done')], turn: 'user' };
  const element = await start(
    thread('a', '#top', waiting),
    thread('b', '#top', { read: true, turn: 'user' }),
  );
  visibility('hidden');
  head(element, 'a').click();
  expect(await reads()).toEqual([]);
  visibility('visible');
  expect(await reads()).toEqual(['a']);
  // the server's answer has not come back yet: the thread still reads unread, and no second read goes
  say(thread('a', '#top', waiting));
  element.selected = 'b';
  element.selected = 'a';
  expect(await reads()).toEqual(['a']);
  say(
    thread('a', '#top', {
      ...waiting,
      messages: [said('agent', 'done'), said('agent', 'more')],
    }),
  );
  expect(await reads()).toEqual(['a', 'a']);
});

test("a pin's click opens its thread in a popover beside the pin, on its right, else its left, else under it, inside the viewport; a second click on that pin closes it", async () => {
  const element = await start(thread('a', '#top'));
  const at = (): unknown[] => {
    const { style } = popover(element);
    return [style.left, style.top, style.width, data(popover(element), 'side')];
  };
  box(pin(element, 'a'), new DOMRect(100, 200, 22, 22));
  pin(element, 'a').click();
  expect([element.selected, popover(element).hidden]).toEqual(['a', false]);
  expect(at()).toEqual(['134px', '194px', '330px', 'right']);
  expect(text(one(element, '#popover .bar'))).toBe('1agent · •#top✕');
  box(pin(element, 'a'), new DOMRect(1100, 200, 22, 22));
  dispatchEvent(new Event('resize'));
  await settle();
  expect(at()).toEqual(['758px', '194px', '330px', 'left']);
  box(pin(element, 'a'), new DOMRect(200, 200, 22, 22));
  viewport(600);
  await settle();
  expect(at()).toEqual(['8px', '230px', '420px', 'below']);
  box(popover(element), new DOMRect(0, 0, 420, 800));
  dispatchEvent(new Event('resize'));
  await settle();
  expect(at()).toEqual(['8px', '92px', '420px', 'none']);
  pin(element, 'a').click();
  expect<unknown[]>([element.selected, popover(element).hidden]).toEqual([undefined, true]);
});

test("a pin's click collapses an expanded card and opens its thread in the popover: one thread is open at a time (㉕); a card's click closes the popover", async () => {
  const element = await start(thread('a', '#top'), thread('b', '#one'));
  head(element, 'a').click();
  pin(element, 'a').click();
  expect([element.selected, data(first(element), 'open'), popover(element).hidden]).toEqual([
    'a',
    'false',
    false,
  ]);
  pin(element, 'b').click();
  expect([element.selected, text(one(element, '#popover .where'))]).toEqual(['b', '#one']);
  head(element, 'a').click();
  expect([element.selected, data(first(element), 'open'), popover(element).hidden]).toEqual([
    'a',
    'true',
    true,
  ]);
});

test('any selection opens its thread in the popover, and none, or its ✕, closes it; an unplaced thread opens as a floating window, low on the left, saying its element is not on this page', async () => {
  const element = await start(thread('a', '#gone'));
  box(popover(element), new DOMRect(0, 0, 330, 300));
  element.selected = 'a';
  const { style } = popover(element);
  expect([style.left, style.top, data(popover(element), 'side')]).toEqual([
    '364px',
    '586px',
    'float',
  ]);
  expect(text(one(element, '#popover .note'))).toBe('⌀ unplaced · #gone is not on this page');
  element.selected = undefined;
  expect(popover(element).hidden).toBe(true);
  element.selected = 'a';
  button(popover(element), '✕').click();
  expect<unknown[]>([element.selected, popover(element).hidden]).toEqual([undefined, true]);
});

test("a message shows its author, its age, whether it was edited and the user's latest the agent has not read; the user's own has Edit, whose box sends `edit` on Enter and Escape cancels, a blank or unchanged one sending nothing and a refused one keeping its words, marked", async () => {
  const messages = [
    said('user', 'first', 2),
    { ...said('agent', 'reply', 1), edited: 'x' },
    said('user', 'again'),
  ];
  const element = await start(thread('a', '#top', { messages }));
  element.selected = 'a';
  expect(inside(element, '#popover .msg .meta').map((meta) => text(meta))).toEqual([
    'you2mEdit',
    'agent1m· edited',
    'younow• unread by agentEdit',
  ]);
  const edit = (): HTMLTextAreaElement => {
    button(inside(element, '#popover .msg')[0]!, 'Edit').click();
    return field(element, '#popover .msg textarea');
  };
  let area = edit();
  expect([area.value, element.shadowRoot!.activeElement]).toEqual(['first', area]);
  expect(text(one(element, '#popover .msg .meta'))).toBe('Enter saves · Esc cancelsCancelSave');
  area.value = '  ';
  key(area, 'Enter');
  await settle();
  area = edit();
  area.value = 'first';
  button(one(element, '#popover .msg'), 'Save').click();
  await settle();
  expect(wire.posted).toEqual([]);
  area = edit();
  area.value = 'line\none';
  key(area, 'Enter', { shiftKey: true });
  expect(key(area, 'Escape').defaultPrevented).toBe(true);
  expect<unknown[]>([element.selected, one(element, '#popover .msg textarea')]).toEqual([
    'a',
    undefined,
  ]);
  edit();
  button(one(element, '#popover .msg'), 'Cancel').click();
  area = edit();
  wire.status = 409;
  area.value = 'firmer';
  key(area, 'Enter');
  await settle();
  expect([wire.posted.at(-1), data(area, 'failed'), area.isConnected]).toEqual([
    { action: 'edit', id: 'a', message: 'first', page: '/', text: 'firmer' },
    'true',
    true,
  ]);
  wire.status = 204;
  key(area, 'Enter');
  await settle();
  expect([data(area, 'failed'), area.isConnected]).toEqual(['false', false]);
});

test('the reply box sends `reply` on Enter, Shift+Enter a new line, nothing when blank; taken, it empties; refused, its words stay, the thread saying its send failed; Send does the same', async () => {
  const element = await start(thread('a', '#top'));
  element.selected = 'a';
  const area = field(element, '#popover .comp textarea');
  expect(area.placeholder).toBe('Reply · Enter sends · Shift+Enter newline');
  key(area, 'Enter');
  area.value = 'more';
  key(area, 'Enter', { shiftKey: true });
  key(area, 'Enter', { isComposing: true });
  expect(wire.posted).toEqual([]);
  wire.status = 409;
  key(area, 'Enter');
  key(area, 'Enter');
  expect(area.disabled).toBe(true);
  await settle();
  expect([wire.posted.length, area.value, text(one(element, '#popover .comp .err'))]).toEqual([
    1,
    'more',
    '✕ send failed · your words are kept · Enter retries',
  ]);
  expect(element.shadowRoot!.activeElement).toBe(area);
  wire.status = 204;
  button(popover(element), 'Send ↵').click();
  await settle();
  const { action, text: words } = wire.posted.at(-1)!;
  expect([action, words, area.value]).toEqual(['reply', 'more', '']);
  expect(one(element, '#popover .comp .err')).toBeUndefined();
});

test('resolve, reopen and delete are the element’s writes; a delete asks first, Yes deleting and No keeping the thread; a resolved thread has no reply box', async () => {
  const element = await start(thread('a', '#top'), thread('r', '#top', { status: 'resolved' }));
  element.resolved = true;
  element.selected = 'a';
  button(popover(element), '✓ Resolve').click();
  button(popover(element), 'Delete thread').click();
  expect(text(one(element, '#popover .comp .meta'))).toBe('✓ ResolveDelete thread?YesNoSend ↵');
  button(popover(element), 'No').click();
  button(popover(element), 'Delete thread').click();
  button(popover(element), 'Yes').click();
  element.selected = 'r';
  expect(one(element, '#popover textarea')).toBeUndefined();
  button(popover(element), '↺ Reopen').click();
  await settle();
  expect(wire.posted.map(({ action, id }) => `${String(action)} ${String(id)}`)).toEqual([
    'resolve a',
    'delete a',
    'reopen r',
  ]);
});

test('a thread that leaves the rail closes: resolved while resolved threads are hidden, or deleted', async () => {
  const element = await start(thread('a', '#top'), thread('b', '#top'));
  element.selected = 'a';
  say(thread('a', '#top', { status: 'resolved' }));
  expect<unknown[]>([element.selected, popover(element).hidden]).toEqual([undefined, true]);
  head(element, 'b').click();
  say([]);
  expect<unknown[]>([element.selected, text(one(element, '#rail .empty'))]).toEqual([
    undefined,
    'No open threads on this page.',
  ]);
});

test("the rail's head carries the `resolved` filter, the element's own: on, resolved threads are listed too, counted beside it", async () => {
  const element = await start(thread('a', '#top'), thread('r', '#top', { status: 'resolved' }));
  const filter = filterOf(element);
  expect([filter.checked, cards(element).length]).toEqual([false, 1]);
  filter.checked = true;
  filter.dispatchEvent(new Event('change'));
  expect([element.resolved, cards(element).length, filterOf(element).checked]).toEqual([
    true,
    2,
    true,
  ]);
});

test("the rail's foot lists every other page with open threads and how many wait on the user, each a link the tab follows there (a framed page's frame, under a shell), from one `GET` of the server's `?pages`, on connect and again only when this page's counts or server change", async () => {
  wire.pages = [
    { open: 2, page: '/docs/', yours: 1 },
    { open: 1, page: '/', yours: 0 },
    { open: 0, page: '/none/', yours: 0 },
    { open: 3, page: '/blog/', yours: 0 },
  ];
  const element = await start(thread('a', '#top'));
  expect(wire.asked).toEqual(['GET http://localhost/hud?pages', 'GET http://localhost/hud?pages']);
  const links = inside<HTMLAnchorElement>(element, '#rail .foot a');
  expect(links.map((link) => [link.getAttribute('href'), text(link)])).toEqual([
    ['/docs/', '/docs/2 open · 1 waiting on you'],
    ['/blog/', '/blog/3 open'],
  ]);
  expect(one(element, '#rail .foot').hidden).toBe(false);
  // unframed, the tab itself goes there: the click is left to the link
  const click = new PointerEvent('click', { cancelable: true });
  links[0]!.onclick!(click);
  expect(click.defaultPrevented).toBe(false);
  say(thread('a', '#top', { messages: [said('user', 'edited')] }));
  await settle();
  expect(wire.asked.length).toBe(2);
  wire.counted = 500;
  say(thread('a', '#top', { turn: 'user' }));
  await settle();
  expect([wire.asked.length, one(element, '#rail .foot').hidden]).toEqual([3, true]);
});

test('Escape closes the popover, then an expanded card; one spent nearer, by an edit or the picker, closes nothing more', async () => {
  const element = await start(thread('a', '#top'));
  element.selected = 'a';
  key(document, 'Escape');
  expect(element.selected).toBeUndefined();
  head(element, 'a').click();
  element.pick();
  key(document, 'Escape');
  expect(element.selected).toBe('a');
  key(document, 'Escape');
  key(document, 'Escape');
  expect(element.selected).toBeUndefined();
});

test("✕ shuts the rail; the chip that stays on screen tallies the page's threads and opens the rail again", async () => {
  const element = await start(thread('a', '#top', { turn: 'user' }));
  const chip = one(element, '#panel .chip');
  expect(chip.hidden).toBe(true);
  button(one(element, '#rail .rbar'), '✕').click();
  expect([one(element, '#rail').hidden, chip.hidden, text(chip)]).toEqual([
    true,
    false,
    'hud · 1 open · 1 unread',
  ]);
  chip.click();
  expect([one(element, '#rail').hidden, chip.hidden, touched()]).toEqual([false, true, untouched]);
});

test("the rail head's + enters the picker, as `c` does", async () => {
  const element = await start();
  const plus = button(one(element, '#rail .rbar'), '+');
  expect(plus.getAttribute('aria-label')).toBe('Comment on the page (c)');
  plus.click();
  expect(document.documentElement.style.cursor).toBe('crosshair');
  key(document, 'Escape');
});

test('the pointer on a card hovers its thread, lighting its pin; the pointer on a pin lights its card', async () => {
  const element = await start(thread('a', '#top'));
  first(element).dispatchEvent(new PointerEvent('pointerenter'));
  expect([element.hovered, data(pin(element, 'a'), 'hovered')]).toEqual(['a', 'true']);
  first(element).dispatchEvent(new PointerEvent('pointerleave'));
  expect(data(first(element), 'hovered')).toBe('false');
  pin(element, 'a').dispatchEvent(new PointerEvent('pointerenter'));
  expect(data(first(element), 'hovered')).toBe('true');
});

test('a field keeps its words, its focus and its selection across every render', async () => {
  const element = await start(thread('a', '#top'));
  element.selected = 'a';
  const area = field(element, '#popover textarea');
  area.value = 'half typed';
  area.focus();
  area.setSelectionRange(2, 4);
  say(thread('a', '#top', { read: true }));
  expect([
    one(element, '#popover textarea'),
    area.value,
    element.shadowRoot!.activeElement,
  ]).toEqual([area, 'half typed', area]);
  expect([area.selectionStart, area.selectionEnd]).toEqual([2, 4]);
});

test('the views are one table: a card and a popover never stand open together, and a cue a view does not list is refused there', () => {
  expect(views).toEqual({
    card: { again: 'none', card: 'card', close: 'none', pin: 'popover' },
    none: { card: 'card', pin: 'popover' },
    popover: { again: 'none', card: 'card', close: 'none', pin: 'popover' },
  });
});

test('leaving the document takes the panel off', async () => {
  const element = await start(thread('a', '#top'));
  element.remove();
  expect(one(element, '#panel')).toBeUndefined();
});

// ─── the pop-out: the rail in a Document Picture-in-Picture window ───────────────────────────────

/**
A browser with Document Picture-in-Picture: a window of its own, each size asked kept, `request` answering in its place when a test says.
*/
const withPip = (
  request?: () => Promise<unknown>,
): { asked: unknown[]; close: ReturnType<typeof mock>; win: Window } => {
  const win = new Window();
  const close = mock(() => {
    // a spy: the window's close does nothing here
  });
  Reflect.set(win, 'close', close);
  const asked: unknown[] = [];
  Reflect.set(globalThis, 'documentPictureInPicture', {
    requestWindow: async (wanted: unknown): Promise<unknown> => {
      asked.push(wanted);
      await Promise.resolve();
      return request ? request() : win;
    },
  });
  return { asked, close, win };
};

/**
The rail's shadow root in the pip window, the latest its popping out made.
*/
const floated = (win: Window): ShadowRoot =>
  [...win.document.body.querySelectorAll('div')].at(-1)!.shadowRoot!;

// the pop-out control, by its name docked or floating
const popControl = '#rail .rbar [aria-label="pop out"], #rail .rbar [aria-label="dock"]';

/**
The pop-out control in the page's rail, or the pip window's.
*/
const control = (scope: ShadowRoot): HTMLButtonElement | undefined =>
  [...scope.querySelectorAll<HTMLButtonElement>(popControl)][0];

/**
The first of `selector` in the rail's shadow root in the pip window.
*/
const afloat = (win: Window, selector: string): HTMLElement =>
  [...floated(win).querySelectorAll<HTMLElement>(selector)][0]!;

/**
The first text box of `selector` in the rail's shadow root in the pip window.
*/
const afloatField = (win: Window, selector: string): HTMLTextAreaElement =>
  [...floated(win).querySelectorAll<HTMLTextAreaElement>(selector)][0]!;

/**
The pop-out control clicked, the window it asks for given.
*/
const popOut = async (element: Link): Promise<void> => {
  control(element.shadowRoot!)!.click();
  await settle();
};

/**
A gesture anywhere on the tab, a key or a press.
*/
const gesture = (kind: 'keydown' | 'pointerdown'): void => {
  document.body.dispatchEvent(
    kind === 'keydown'
      ? new KeyboardEvent(kind, { bubbles: true, key: 'a' })
      : new Event(kind, { bubbles: true }),
  );
};

/**
An element whose connection ended while its rail floated, connected again: the window it floated in, and the element.
*/
const reconnected = async (
  isRefused = false,
): Promise<ReturnType<typeof withPip> & { element: Link }> => {
  let isAgain = false;
  const floating = withPip(async () => {
    await Promise.resolve();
    return isAgain && isRefused ? Promise.reject(new Error('denied')) : floating.win;
  });
  const element = await start(thread('a', '#top'));
  await popOut(element);
  element.remove();
  isAgain = true;
  document.body.append(element);
  return { ...floating, element };
};

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'documentPictureInPicture');
});

test('without Document Picture-in-Picture the rail has no pop-out control', async () => {
  const element = await start();
  expect(control(element.shadowRoot!)).toBeUndefined();
});

test("the rail head's pop-out control floats the rail into a window its size, in a shadow root of its own there, styled by hud's sheet and themed by the element's `--hud-*` properties; the page keeps the popover and no rail, and the control docks", async () => {
  const { asked, win } = withPip();
  const element = await start(thread('a', '#top'));
  element.style.setProperty('--hud-accent', '#123456');
  box(one(element, '#rail'), new DOMRect(0, 0, 380, 900.4));
  expect([control(element.shadowRoot!)?.title, text(control(element.shadowRoot!))]).toEqual([
    'pop out',
    '⧉',
  ]);
  await popOut(element);
  expect(asked).toEqual([{ height: 900, width: 380 }]);
  expect(one(element, '#rail')).toBeUndefined();
  expect(afloat(win, '#panel > #rail').id).toBe('rail');
  expect(floated(win).adoptedStyleSheets).toHaveLength(1);
  expect(win.document.body.style.getPropertyValue('--hud-accent')).toBe('#123456');
  const docking = control(floated(win))!;
  expect([docking.title, text(docking), one(element, '.chip').hidden]).toEqual(['dock', '⊟', true]);
  // a pin still opens its thread in the page, in the whole width: on its right, where a docked rail leaves room only on its left
  box(pin(element, 'a'), new DOMRect(1100, 200, 22, 22));
  pin(element, 'a').click();
  expect([popover(element).hidden, data(popover(element), 'side')]).toEqual([false, 'right']);
});

test('in the window the rail still works: a card expands its thread, selects its pin in the page and brings its element into view; the reply box, edit, resolve and delete write; + enters the picker in the page; a field keeps its focus across renders; Escape there closes what is open', async () => {
  const { win } = withPip();
  const element = await start(thread('a', '#top', { image: '/__hud/shot/a.png' }));
  await popOut(element);
  const shown = spyOn(document.querySelector('#top')!, 'scrollIntoView');
  afloat(win, '.card[data-id="a"] .head').click();
  expect([element.selected, data(pin(element, 'a'), 'selected'), popover(element).hidden]).toEqual([
    'a',
    'true',
    true,
  ]);
  expect(shown).toHaveBeenCalledWith({ behavior: 'smooth', block: 'nearest' });
  expect(afloat(win, '.shot').getAttribute('src')).toBe('http://localhost/__hud/shot/a.png');
  const area = afloatField(win, '.card textarea');
  area.value = 'from the window';
  area.focus();
  say(thread('a', '#top', { read: true }));
  expect(floated(win).activeElement).toBe(area);
  key(area, 'Enter');
  await settle();
  button(afloat(win, '.card'), 'Edit').click();
  const editing = afloatField(win, '[aria-label="Edit message"]');
  editing.value = 'edited';
  key(editing, 'Enter');
  await settle();
  button(afloat(win, '.card'), '✓ Resolve').click();
  button(afloat(win, '.card'), 'Delete thread').click();
  button(afloat(win, '.card'), 'Yes').click();
  await settle();
  expect(wire.posted.map(({ action }) => action)).toEqual(['reply', 'edit', 'resolve', 'delete']);
  button(afloat(win, '.rbar'), '+').click();
  expect(document.documentElement.style.cursor).toBe('crosshair');
  key(document, 'Escape');
  key(win.document, 'Escape');
  expect([element.selected, data(one(element, '#pins button'), 'selected')]).toEqual([
    undefined,
    'false',
  ]);
});

test('the dock control, the window closing and ✕ bring the rail back into the page and close the window; ✕ shuts it too', async () => {
  const { close, win } = withPip();
  const element = await start(thread('a', '#top'));
  await popOut(element);
  control(floated(win))!.click();
  expect([
    one(element, '#rail').hidden,
    control(element.shadowRoot!)?.title,
    close.mock.calls.length,
  ]).toEqual([false, 'pop out', 1]);
  await popOut(element);
  win.dispatchEvent(new Event('pagehide'));
  expect([one(element, '#rail').hidden, close.mock.calls.length]).toEqual([false, 2]);
  await popOut(element);
  button(afloat(win, '.rbar'), '✕').click();
  expect([
    one(element, '#rail').hidden,
    one(element, '.chip').hidden,
    close.mock.calls.length,
  ]).toEqual([true, false, 3]);
});

test('a refused window leaves the rail docked; one that arrives after the connection ended is closed', async () => {
  withPip(async () => {
    await Promise.resolve();
    throw new Error('denied');
  });
  const element = await start(thread('a', '#top'));
  await popOut(element);
  expect([one(element, '#rail').hidden, control(element.shadowRoot!)?.title]).toEqual([
    false,
    'pop out',
  ]);
  const arrival = Promise.withResolvers<unknown>();
  const late = withPip(async () => {
    await Promise.resolve();
    return arrival.promise;
  });
  control(element.shadowRoot!)!.click();
  element.remove();
  arrival.resolve(late.win);
  await settle();
  expect(late.close).toHaveBeenCalledTimes(1);
});

test('a connection that ends while the rail floats closes its window, and the next opens the rail parked: docked, its control saying so, its own click asking nothing, for the gesture before it already asks', async () => {
  const { asked, close, element } = await reconnected();
  expect([
    one(element, '#rail').hidden,
    control(element.shadowRoot!)?.title,
    close.mock.calls.length,
  ]).toEqual([false, 'click anywhere to pop back out', 1]);
  control(element.shadowRoot!)!.click();
  await settle();
  expect(asked).toHaveLength(1);
});

test.each(['pointerdown', 'keydown'] as const)(
  'the first %s on the tab while the rail is parked pops it back out, once',
  async (kind) => {
    const { asked, element, win } = await reconnected();
    gesture(kind);
    await settle();
    expect([asked.length, one(element, '#rail'), control(floated(win))?.title]).toEqual([
      2,
      undefined,
      'dock',
    ]);
    gesture(kind);
    await settle();
    expect(asked).toHaveLength(2);
  },
);

test('a refused window while the rail is parked docks it for good', async () => {
  const { element } = await reconnected(true);
  gesture('pointerdown');
  await settle();
  expect([one(element, '#rail').hidden, control(element.shadowRoot!)?.title]).toEqual([
    false,
    'pop out',
  ]);
});

test('✕ on a parked rail ends the wait: a gesture then asks for nothing', async () => {
  const { asked, element } = await reconnected();
  button(one(element, '#rail .rbar'), '✕').click();
  gesture('pointerdown');
  await settle();
  expect([asked.length, control(element.shadowRoot!)?.title]).toEqual([1, 'pop out']);
});

test('a new element, as a reload makes, opens its rail docked: nothing of a floating rail outlives its page', async () => {
  withPip();
  const element = await start(thread('a', '#top'));
  await popOut(element);
  element.remove();
  const next = await start(thread('a', '#top'));
  expect([next === element, control(next.shadowRoot!)?.title]).toEqual([false, 'pop out']);
});

test('the floats are one table: a connection ending while the rail floats leaves the next parked, never floating, and a lift a float does not list is refused there', () => {
  expect(floats).toEqual({
    docked: { pop: 'pip' },
    parked: { dock: 'docked', pop: 'pip' },
    pip: { dock: 'docked', restore: 'parked' },
  });
});
