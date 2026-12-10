import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { afterAll, afterEach, beforeAll, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import {
  type Hud,
  type HudEvents,
  type Thread,
  glyph,
  mount,
  nearest,
  pinOf,
  placeOf,
  resolve,
  selectorFor,
  unique,
  visible,
} from './index.js';
import type { Rect } from './shot.js';

const fixture = `<main><h1 id="top">a</h1><p>b</p><p id="dup">c</p><p id="dup">d</p></main>
  <section><p style="display: none">e</p><input><div contenteditable="true"></div><div style="overflow-x: auto"><b>f</b></div></section><hud-link-old></hud-link-old>`;

beforeAll(() => {
  // a shell's frame is a real one, its page a srcdoc
  GlobalRegistrator.register({
    settings: { enableIframePageLoading: true },
    url: 'http://localhost/',
  });
});
afterAll(async () => {
  await GlobalRegistrator.unregister();
});
const mounted: Hud[] = [];
const painted: Rect[] = [];
// the window each paint was asked of
const scenes: unknown[] = [];
beforeEach(() => {
  sessionStorage.clear();
  painted.length = 0;
  scenes.length = 0;
  const parser = new DOMParser();
  document.body.replaceChildren(...parser.parseFromString(fixture, 'text/html').body.childNodes);
});
afterEach(() => {
  for (const hud of mounted.splice(0)) {
    hud.destroy();
  }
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
const key = (init: KeyboardEventInit, element: Element = document.body): boolean =>
  element.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, composed: true, ...init }));
const pointer = (type: string, element: Element, at: number | [number, number] = 0): boolean => {
  const point: [number, number] = typeof at === 'number' ? [at, at] : at;
  const [clientX, clientY] = point;
  return element.dispatchEvent(
    new PointerEvent(type, { bubbles: true, cancelable: true, clientX, clientY, composed: true }),
  );
};
const label = (pin: Element): string | null => pin.getAttribute('aria-label');
const size = (image: SVGSVGElement): (string | null)[] =>
  ['viewBox', 'width', 'height'].map((name) => image.getAttribute(name));
const paths = (image: SVGSVGElement): string[] =>
  [...image.querySelectorAll('path')].map((path) => path.getAttribute('d')!);
const thread = (
  id: string,
  selector: string,
  { page = '/', status = 'open', ...rest }: Partial<Thread> = {},
): Thread => ({
  id,
  messages: [{ at: '2026-10-22T00:00:00Z', author: 'agent', text: `on ${id}` }],
  page,
  selector,
  state: status === 'open' ? 'open.yours.read' : 'resolved',
  status,
  x: 50,
  y: 50,
  ...rest,
});
const png = 'data:image/png;base64,iVBORw0KGgo=';
// happy-dom cannot rasterize: the painter is stubbed at mount's seam
const shoot = async (rect: Rect, _scale?: number, view?: unknown): Promise<string> => {
  painted.push(rect);
  scenes.push(view);
  await Bun.sleep(0);
  return png;
};
const broken = async (): Promise<string> => {
  await Bun.sleep(0);
  throw new Error('no paint');
};
const setup = (
  threads: Thread[] = [],
  painter = shoot,
): { hud: Hud; seen: unknown[][]; shadow: ShadowRoot } => {
  const hud = mount({ shoot: painter, threads });
  mounted.push(hud);
  const seen: unknown[][] = [];
  for (const name of [
    'hud:anchor',
    'hud:delete',
    'hud:edit',
    'hud:open',
    'hud:read',
    'hud:reopen',
    'hud:reply',
    'hud:resolve',
    'hud:select',
  ] as const) {
    query('hud-link-old').addEventListener(name, (event) => {
      seen.push([name, event.detail]);
    });
  }
  return { hud, seen, shadow: query('hud-link-old> div').shadowRoot! };
};

const control = (shadow: ShadowRoot, selector: string): HTMLElement =>
  shadow.querySelector<HTMLElement>(selector)!;
/**
The edit box of a message being edited, when there is one.
*/
const boxIn = (shadow: ShadowRoot): HTMLTextAreaElement | undefined => {
  const found = control(shadow, 'article textarea');
  return found instanceof HTMLTextAreaElement ? found : undefined;
};
const item = (shadow: ShadowRoot, name: string): HTMLElement =>
  [...shadow.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    ({ textContent }) => textContent === name,
  )!;
const funnel = (shadow: ShadowRoot): HTMLElement => control(shadow, '[aria-label="filter"]');
/**
Show resolved threads, as the owner does: the menu, its checkbox, the menu shut again.
*/
const reveal = (shadow: ShadowRoot): void => {
  funnel(shadow).click();
  control(shadow, 'input').click();
  funnel(shadow).click();
};

test('selectorFor grows a short unique selector', () => {
  const paragraphs = document.querySelectorAll('p');
  expect(selectorFor(query('h1'))).toBe('#top');
  expect(selectorFor(query('main'))).toBe('main');
  expect(selectorFor(paragraphs[0]!)).toBe('main > p:nth-of-type(1)');
  expect(selectorFor(paragraphs[2]!)).toBe('p:nth-of-type(3)');
  expect(selectorFor(query('section p'))).toBe('section > p:nth-of-type(1)');
  expect(selectorFor(document.createElement('i'))).toBe('i:nth-of-type(1)');
});

test('resolve, unique, visible', () => {
  expect(resolve('#top')).toBe(query('h1'));
  expect(resolve('h1', query('section'))).toBeUndefined();
  expect(resolve('[')).toBeUndefined();
  expect([unique('#top'), unique('#dup'), unique('main', query('main'))]).toEqual([
    true,
    false,
    false,
  ]);
  expect([visible(query('h1')), visible(query('section p'))]).toEqual([true, false]);
});

test('pinOf and placeOf convert between client points and box percentages', () => {
  box(query('h1'), new DOMRect(10, 20, 200, 100));
  expect(pinOf(query('h1'), 60, 45)).toEqual({ x: 25, y: 25 });
  expect(pinOf(query('h1'), -5, 500)).toEqual({ x: 0, y: 100 });
  expect(pinOf(query('p'), 3, 3)).toEqual({ x: 100, y: 100 });
  expect(placeOf(query('h1'), { x: 25, y: 25 })).toEqual({ left: 60, top: 45 });
});

test('mount needs a <hud-link-old> and leaves nothing behind', () => {
  query('hud-link-old').remove();
  expect(() => mount()).toThrow('no <hud-link-old>');
  const host = document.createElement('hud-link-old');
  document.body.append(host);
  const hud = mount({ host, page: '/x' });
  expect([hud.page, hud.threads, host.children.length]).toEqual(['/x', [], 1]);
  hud.destroy();
  expect(host.children.length).toBe(0);
  key({ key: 'c' });
});

test('the picker opens a compose popover and submits hud:open', () => {
  const { seen, shadow } = setup();
  const outline = shadow.querySelector<HTMLElement>('#box')!;
  const click = (init: MouseEventInit = {}): boolean =>
    query('h1').dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, ...init }),
    );
  box(query('h1'), new DOMRect(0, 0, 100, 40));
  for (const init of [{ key: 'c', metaKey: true }, { key: 'c', repeat: true }, { key: 'x' }]) {
    key(init);
  }
  key({ key: 'c' }, query('input'));
  key({ key: 'c' }, query('[contenteditable]'));
  pointer('pointermove', query('h1'));
  expect(outline.hidden).toBe(true);
  key({ key: 'c' });
  pointer('pointermove', query('h1'));
  expect([outline.hidden, outline.style.width]).toEqual([false, '100px']);
  pointer('pointermove', query('hud-link-old'));
  expect(outline.hidden).toBe(true);
  key({ key: 'Escape' });
  key({ key: 'Escape' });
  expect(click()).toBe(true);
  key({ key: 'c' });
  key({ key: 'c' });
  key({ key: 'c' });
  query('hud-link-old').click();
  expect(click({ clientX: 25, clientY: 10 })).toBe(false);
  const area = shadow.querySelector('textarea')!;
  key({ key: 'Enter' }, area);
  key({ key: 'Enter', shiftKey: true }, area);
  area.value = ' looks off ';
  key({ key: 'c' }, area);
  key({ key: 'Enter' }, area);
  expect(seen).toEqual([['hud:open', { selector: '#top', text: 'looks off', x: 25, y: 25 }]]);
  expect(shadow.querySelector('#compose')).toBeNull();
  key({ key: 'c' });
  click();
  key({ key: 'Escape' }, shadow.querySelector('textarea')!);
  expect(shadow.querySelector('#compose')).toBeNull();
});

test('picking sets a crosshair; a click drafts the next pin until the thread arrives', () => {
  const { style } = document.documentElement;
  style.cursor = 'help';
  const threads = [thread('a', '#top'), thread('r', 'p', { status: 'resolved' })];
  const { hud, shadow } = setup(threads);
  reveal(shadow);
  const cursors: string[] = [];
  const draft = (): HTMLElement | undefined =>
    shadow.querySelector<HTMLElement>('[data-draft="true"]') ?? undefined;
  const pickH1 = (): void => {
    hud.pick();
    cursors.push(style.cursor);
    query('h1').dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 25, clientY: 10 }));
    cursors.push(style.cursor);
  };
  box(query('h1'), new DOMRect(0, 0, 100, 40));
  hud.pick();
  key({ key: 'Escape' });
  cursors.push(style.cursor);
  hud.pick();
  pickH1();
  expect([label(draft()!), draft()!.style.left, draft()!.style.top]).toEqual(['2', '25px', '10px']);
  key({ key: 'Escape' }, shadow.querySelector('[placeholder="comment"]')!);
  expect(draft()).toBeUndefined();
  pickH1();
  const area = shadow.querySelector<HTMLTextAreaElement>('[placeholder="comment"]')!;
  area.value = 'here';
  key({ key: 'Enter' }, area);
  expect(draft()).toBeDefined();
  hud.threads = [...threads, thread('b', '#top')];
  expect([
    draft(),
    ...[...shadow.querySelectorAll('button[data-status]')].map((button) => label(button)),
  ]).toEqual([undefined, '1', '2', '✓']);
  hud.pick();
  hud.destroy();
  expect([...cursors, style.cursor]).toEqual([
    'help',
    'crosshair',
    'help',
    'crosshair',
    'help',
    'help',
  ]);
});

test('pins, panel, reply, resolve, re-anchor', async () => {
  const threads = [
    thread('r', 'p', { status: 'resolved' }),
    thread('a', '#top'),
    thread('gone', '#nope'),
    thread('hidden', 'section p'),
    thread('else', '#top', { page: '/other' }),
  ];
  const { hud, seen, shadow } = setup(threads);
  reveal(shadow);
  const pins = (): HTMLElement[] => [
    ...shadow.querySelectorAll<HTMLElement>('button[data-status]'),
  ];
  const [pin] = pins();
  const drop = spyOn(document, 'elementFromPoint');
  const drag = (to: number): void => {
    pointer('pointerdown', pins()[0]!);
    pointer('pointermove', document.body, to);
    pointer('pointerup', document.body, to);
  };
  expect(pins().map((button) => [label(button), button.hidden])).toEqual([
    ['1', false],
    ['2', true],
    ['3', true],
    ['✓', false],
  ]);
  box(query('h1'), new DOMRect(0, 100, 100, 40));
  query('h1').append('!');
  await frame();
  expect([pin!.style.left, pin!.style.top]).toEqual(['50px', '120px']);
  pin!.click();
  expect(shadow.querySelector('aside')!.hidden).toBe(false);
  shadow.querySelectorAll('header')[1]!.click();
  const reply = shadow.querySelector('textarea')!;
  reply.value = 'done';
  key({ key: 'Enter' }, reply);
  key({ key: 'Escape' }, reply);
  reply.focus();
  control(shadow, '[aria-label="Resolve"]').click();
  box(query('main p'), new DOMRect(0, 0, 10, 10));
  drop.mockReturnValue(query('main p'));
  drag(1);
  drag(5);
  drop.mockReturnValue(query('hud-link-old> div'));
  drag(9);
  drop.mockRestore();
  expect(shadow.activeElement).toBe(reply);
  expect(seen).toEqual([
    ['hud:select', { id: 'a' }],
    ['hud:select', { id: 'a' }],
    ['hud:reply', { id: 'a', text: 'done' }],
    ['hud:resolve', { id: 'a' }],
    ['hud:select', { id: 'a' }],
    ['hud:anchor', { id: 'a', selector: 'main > p:nth-of-type(1)', x: 50, y: 50 }],
  ]);
  shadow.querySelector('header')!.click();
  shadow.querySelector<HTMLElement>('button[data-id=""]')!.click();
  expect(shadow.querySelector('aside')!.hidden).toBe(true);
  hud.select('r');
  expect(label(shadow.querySelector('[data-on="true"]')!)).toBe('✓');
  control(shadow, '[aria-label="Reopen"]').click();
  control(shadow, '[aria-label="more"]').click();
  item(shadow, 'Delete thread').click();
  expect(seen.slice(-3)).toEqual([
    ['hud:reopen', { id: 'r' }],
    ['hud:select', { id: 'r' }],
    ['hud:delete', { id: 'r' }],
  ]);
  hud.page = '/other';
  hud.threads = [...threads, thread('b', 'p', { page: '/other' })];
  expect([hud.page, hud.threads.length, pins().map((button) => label(button))]).toEqual([
    '/other',
    6,
    ['1', '2'],
  ]);
  hud.pick();
  hud.destroy();
});

test('glyph draws font outlines on a shared 10px box, one path per character', () => {
  expect(paths(glyph('0123456789✓')).map((path) => /^M\d/u.test(path))).toEqual(
    Array.from({ length: 11 }, () => true),
  );
  expect(size(glyph('7'))).toEqual(['0 0 8 10', '8', '10']);
  expect(size(glyph('12'))).toEqual(['0 0 16 10', '16', '10']);
  expect(size(glyph('100'))).toEqual(['0 0 24 10', '24', '10']);
  expect(paths(glyph('12'))).toEqual([...paths(glyph('1')), ...paths(glyph('2'))]);
  expect([paths(glyph('x')), ...size(glyph('x'))]).toEqual([[], '0 0 0 10', '0', '10']);
});

test('a pin hides while a clipping frame has scrolled its anchor out, and follows the frame back', async () => {
  const anchor = query('b');
  box(anchor.parentElement!, new DOMRect(0, 0, 100, 40));
  box(anchor, new DOMRect(150, 0, 20, 20));
  const { shadow } = setup([thread('f', 'b')]);
  const pin = shadow.querySelector<HTMLElement>('button[data-status]')!;
  expect(pin.hidden).toBe(true);
  box(anchor, new DOMRect(40, 0, 20, 20));
  anchor.parentElement!.dispatchEvent(new Event('scroll'));
  await frame();
  expect([pin.hidden, pin.style.left]).toEqual([false, '50px']);
});

const type = (area: HTMLTextAreaElement, value: string): void => {
  area.value = value;
  area.dispatchEvent(new Event('input'));
};
const within = (shadow: ShadowRoot, parent: string): HTMLTextAreaElement =>
  shadow.querySelector(parent)!.querySelector('textarea')!;
const composeArea = (shadow: ShadowRoot): HTMLTextAreaElement => within(shadow, '#compose');
const replyArea = (shadow: ShadowRoot): HTMLTextAreaElement => within(shadow, 'aside');
const clickAt = (element: Element, [clientX, clientY]: [number, number]): void => {
  element.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX, clientY }));
};
const owned = (state: string, edited?: string): Thread =>
  thread('e', '#top', {
    messages: [
      {
        at: '2026-10-22T00:00:00Z',
        author: 'user',
        ...(edited !== undefined && { edited }),
        text: 'first',
      },
      { at: '2026-10-22T00:00:01Z', author: 'agent', text: 'answer' },
    ],
    state,
  });

test('a remount restores the panel, the picker, a half-typed reply and a comment being composed', () => {
  const threads = [thread('a', '#top')];
  const { cursor } = document.documentElement.style;
  const first = setup(threads);
  first.hud.select('a');
  type(replyArea(first.shadow), 'half a reply');
  first.hud.destroy();
  const second = setup(threads);
  expect([
    second.shadow.querySelector('aside')!.hidden,
    replyArea(second.shadow).value,
    second.shadow.querySelector('[data-on="true"]')?.getAttribute('aria-label'),
  ]).toEqual([false, 'half a reply', '1']);
  box(query('h1'), new DOMRect(0, 0, 100, 40));
  second.hud.pick();
  second.hud.destroy();
  const third = setup(threads);
  expect(document.documentElement.style.cursor).toBe('crosshair');
  clickAt(query('h1'), [25, 10]);
  type(composeArea(third.shadow), 'half a comment');
  third.hud.destroy();
  const fourth = setup(threads);
  expect([
    document.documentElement.style.cursor,
    composeArea(fourth.shadow).value,
    fourth.shadow.querySelector<HTMLElement>('[data-draft="true"]')!.style.left,
  ]).toEqual([cursor, 'half a comment', '25px']);
  // a threads frame while composing keeps the hollow pin
  fourth.hud.threads = [...threads, thread('b', '#top')];
  expect(fourth.shadow.querySelector('[data-draft="true"]')).not.toBeNull();
  key({ key: 'Escape' }, composeArea(fourth.shadow));
  expect(sessionStorage.getItem('hud:text:compose')).toBeNull();
});

test('a corrupt or stale snapshot is dropped; a composing tab whose anchor is gone still opens', () => {
  sessionStorage.setItem('hud:layer', '{');
  sessionStorage.setItem('hud:draft:reply:a', '{');
  const first = setup([thread('a', '#top')]);
  first.hud.select('a');
  type(replyArea(first.shadow), 'x');
  first.hud.destroy();
  sessionStorage.setItem(
    'hud:layer',
    JSON.stringify({
      children: {},
      context: { aim: { selector: '#gone', x: 1, y: 2 } },
      status: 'active',
      value: { panel: 'closed', pointer: 'composing' },
    }),
  );
  const second = setup();
  expect(second.shadow.querySelector<HTMLElement>('#compose')!.style.left).toBe('0px');
});

test('a press that travels past the slop draws a box on the smallest element holding it', () => {
  const { seen, shadow } = setup();
  const outline = shadow.querySelector<HTMLElement>('#box')!;
  box(query('h1'), new DOMRect(0, 0, 100, 40));
  box(query('main'), new DOMRect(0, 0, 200, 200));
  key({ key: 'c' });
  pointer('pointerdown', query('hud-link-old'), 10);
  pointer('pointerdown', query('h1'), 10);
  pointer('pointermove', query('h1'), 11);
  pointer('pointermove', query('h1'), [60, 30]);
  pointer('pointermove', query('h1'), [70, 30]);
  expect([outline.hidden, outline.style.width, outline.style.height]).toEqual([
    false,
    '60px',
    '20px',
  ]);
  pointer('pointerup', query('h1'), [70, 30]);
  const swallowed = query('h1').dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true }),
  );
  expect(swallowed).toBe(false);
  expect(shadow.querySelector('[data-frame]')).not.toBeNull();
  const area = composeArea(shadow);
  type(area, 'a box');
  key({ key: 'Enter' }, area);
  expect(seen).toEqual([
    ['hud:open', { height: 50, selector: '#top', text: 'a box', width: 60, x: 10, y: 25 }],
  ]);
  // a press and release without a drag is a click
  key({ key: 'c' });
  pointer('pointerdown', query('h1'), 10);
  pointer('pointerup', query('h1'), 10);
  clickAt(query('h1'), [10, 10]);
  key({ key: 'Escape' }, composeArea(shadow));
  // a box wider than its element climbs to the element that holds it
  box(query('p'), new DOMRect(0, 0, 10, 10));
  key({ key: 'c' });
  pointer('pointerdown', query('p'), 5);
  pointer('pointermove', query('p'), [40, 40]);
  pointer('pointerup', query('p'), [40, 40]);
  const climbed = composeArea(shadow);
  type(climbed, 'wide');
  key({ key: 'Enter' }, climbed);
  expect(seen.at(-1)).toEqual([
    'hud:open',
    { height: 17.5, selector: 'main', text: 'wide', width: 17.5, x: 2.5, y: 2.5 },
  ]);
});

const dragBox = (): void => {
  box(query('h1'), new DOMRect(0, 0, 100, 40));
  key({ key: 'c' });
  pointer('pointerdown', query('h1'), 10);
  pointer('pointermove', query('h1'), [70, 30]);
  pointer('pointerup', query('h1'), [70, 30]);
};
test("a drag while aiming is the layer's alone: the page under it never sees the press, move or release", async () => {
  setup();
  const seen: string[] = [];
  for (const name of ['pointerdown', 'pointermove', 'pointerup']) {
    query('h1').addEventListener(name, () => {
      seen.push(name);
    });
  }
  dragBox();
  expect(seen).toEqual([]);
  await frame();
});

const shotKey = 'hud:shot:compose';
const kept = (): string | undefined => sessionStorage.getItem(shotKey) ?? undefined;
const pictureIn = (shadow: ShadowRoot): HTMLImageElement =>
  shadow.querySelector('#compose')!.querySelector('img')!;

test('a box comment carries a shot: painted at release, shown while composing, kept in the tab, sent', async () => {
  const first = setup();
  dragBox();
  expect(painted).toEqual([{ height: 20, left: 10, top: 10, width: 60 }]);
  const picture = pictureIn(first.shadow);
  expect(picture.hidden).toBe(true);
  await frame();
  expect([picture.hidden, picture.src, kept()]).toEqual([false, png, png]);
  first.hud.destroy();
  const second = setup();
  expect(pictureIn(second.shadow).src).toBe(png);
  const area = composeArea(second.shadow);
  type(area, 'boxed');
  key({ key: 'Enter' }, area);
  expect(second.seen).toEqual([
    [
      'hud:open',
      { height: 50, selector: '#top', shot: png, text: 'boxed', width: 60, x: 10, y: 25 },
    ],
  ]);
  expect(kept()).toBeUndefined();
});

test('a point comment has no shot', async () => {
  const { seen, shadow } = setup();
  box(query('h1'), new DOMRect(0, 0, 100, 40));
  key({ key: 'c' });
  clickAt(query('h1'), [25, 10]);
  await frame();
  const area = composeArea(shadow);
  type(area, 'dot');
  key({ key: 'Enter' }, area);
  expect([painted.length, seen.at(-1), kept()]).toEqual([
    0,
    ['hud:open', { selector: '#top', text: 'dot', x: 25, y: 25 }],
    undefined,
  ]);
  expect(JSON.stringify(seen.at(-1))).not.toContain('shot');
});

test('a page script asks the host for a paint: painted at the dispatch, answered by `done`, "" on a failure', async () => {
  const asked = async (painter: typeof shoot): Promise<string[]> => {
    const { hud } = setup([], painter);
    const rect = { height: 9, left: 1, top: 2, width: 8 };
    const urls: string[] = [];
    query('hud-link-old').dispatchEvent(
      new CustomEvent('hud:paint', {
        detail: {
          done: (url: string): void => {
            urls.push(url);
          },
          rect,
          scale: 1,
        },
      }),
    );
    expect(urls).toEqual([]);
    await frame();
    hud.destroy();
    return urls;
  };
  expect(await asked(shoot)).toEqual([png]);
  expect(painted).toEqual([{ height: 9, left: 1, top: 2, width: 8 }]);
  expect(await asked(broken)).toEqual(['']);
});

const ask = (id: string): void => {
  query('hud-link-old').dispatchEvent(new CustomEvent('hud:show', { detail: { id } }));
};

test('a page script asks the host to show a thread: selected, panel open, `hud:select` says so', () => {
  const { seen, shadow } = setup([thread('a', '#top'), thread('b', '#top')]);
  ask('b');
  expect([
    shadow.querySelector('aside')!.hidden,
    shadow.querySelector<HTMLElement>('[data-on="true"]')!.dataset['id'],
    seen,
  ]).toEqual([false, 'b', [['hud:select', { id: 'b' }]]]);
  ask('');
  expect([shadow.querySelector('aside')!.hidden, seen]).toEqual([true, seen]);
});

const act = (detail: HudEvents['agent']): boolean =>
  query('hud-link-old').dispatchEvent(new CustomEvent('hud:agent', { cancelable: true, detail }));

test('a page script plays the agent on the threads the layer holds, through the machine: read, status, reply, resolve, delete', () => {
  const { hud } = setup([
    thread('a', '#top', { state: 'open.waiting.queued' }),
    thread('b', '#top'),
  ]);
  const mine = (): Pick<Thread, 'activity' | 'state' | 'status'> & { said: string[] } => {
    const { activity, messages, state, status } = hud.threads[0]!;
    return { activity, said: messages.map(({ text }) => text), state, status };
  };
  // a queued comment is read first; a move the machine refuses, or an unknown thread, is cancelled
  expect([act({ id: 'a', text: 'x', type: 'reply' }), act({ id: 'zz', type: 'read' })]).toEqual([
    false,
    false,
  ]);
  expect(act({ id: 'a', type: 'read' })).toBe(true);
  expect(mine().state).toBe('open.waiting.read');
  expect(act({ id: 'a', text: 'planning it', type: 'status' })).toBe(true);
  expect(mine()).toMatchObject({ activity: 'planning it', state: 'open.status' });
  expect(act({ id: 'a', text: 'done', type: 'reply' })).toBe(true);
  expect(mine()).toMatchObject({ said: ['on a', 'done'], state: 'open.yours.unread' });
  expect(act({ id: 'a', type: 'resolve' })).toBe(true);
  expect(mine()).toMatchObject({ state: 'resolved', status: 'resolved' });
  expect(act({ id: 'a', type: 'delete' })).toBe(true);
  expect(hud.threads.map(({ id }) => id)).toEqual(['b']);
});

test('a shot too big for the tab is shown but not kept; a failed or late paint adds nothing', async () => {
  const real = sessionStorage;
  // the tab's storage refuses the shot alone
  const quota = {
    getItem: (name: string): string | null => real.getItem(name),
    removeItem: (name: string): void => {
      real.removeItem(name);
    },
    setItem: (name: string, value: string): void => {
      if (name === shotKey) {
        throw new Error('quota');
      }
      real.setItem(name, value);
    },
  };
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: quota });
  const first = setup();
  dragBox();
  await frame();
  expect([pictureIn(first.shadow).src, kept()]).toEqual([png, undefined]);
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: real });
  key({ key: 'Escape' }, composeArea(first.shadow));
  first.hud.destroy();
  const failing = setup([], broken);
  dragBox();
  await frame();
  expect(pictureIn(failing.shadow).hidden).toBe(true);
  key({ key: 'Escape' }, composeArea(failing.shadow));
  failing.hud.destroy();
  const late = Promise.withResolvers<string>();
  const slow = setup([], async () => late.promise);
  dragBox();
  key({ key: 'Escape' }, composeArea(slow.shadow));
  late.resolve(png);
  await frame();
  expect(kept()).toBeUndefined();
});

test('a thread with a shot shows it at the top, above the first message, as a bare image', () => {
  const { hud, shadow } = setup([
    thread('s', '#top', { shot: '/__hud/shot/s.png' }),
    thread('p', '#top'),
  ]);
  hud.select('s');
  const [boxed, pointed] = [...shadow.querySelectorAll('section')];
  const image = boxed!.querySelector(':scope > header + img')!;
  expect([
    image.getAttribute('src'),
    boxed!.querySelector('a') ?? undefined,
    pointed!.querySelector('img') ?? undefined,
  ]).toEqual(['/__hud/shot/s.png', undefined, undefined]);
});

test('a posted box thread has its pin at the far corner and draws no frame', async () => {
  const { shadow } = setup([thread('b', '#top', { height: 40, width: 30, x: 10, y: 20 })]);
  box(query('h1'), new DOMRect(0, 100, 100, 40));
  query('h1').append('!');
  await frame();
  const pin = shadow.querySelector<HTMLElement>('button[data-status]')!;
  expect(shadow.querySelector('[data-frame]')).toBeNull();
  expect([pin.style.left, pin.style.top]).toEqual(['40px', '124px']);
});

test('an unread answer marks its pin and list, and showing it emits hud:read', () => {
  const { hud, seen, shadow } = setup([thread('u', '#top', { state: 'open.yours.unread' })]);
  expect(shadow.querySelector<HTMLElement>('button[data-status]')!.dataset['unread']).toBe('true');
  expect(seen).toEqual([]);
  shadow.querySelector<HTMLElement>('button[data-status]')!.click();
  expect(seen).toEqual([
    ['hud:read', { id: 'u' }],
    ['hud:select', { id: 'u' }],
  ]);
  expect(shadow.querySelector('section')!.querySelector('header')!.textContent).toBe(
    '1 open · unread',
  );
  hud.threads = [thread('u', '#top')];
  expect(seen).toHaveLength(2);
});

test('receipts, the agent status, and an edit that emits hud:edit and shows edited', () => {
  const { hud, seen, shadow } = setup([owned('open.waiting.queued')]);
  hud.select('e');
  const small = (): (string | null)[] =>
    [...shadow.querySelectorAll('small')].map(({ textContent }) => textContent);
  expect(small()).toEqual(['queued']);
  hud.threads = [owned('open.status', '2026-10-22T00:00:09Z')];
  expect(small()).toEqual(['edited', 'read']);
  expect(shadow.textContent).toContain('agent · on it…');
  hud.threads = [{ ...owned('open.status', '2026-10-22T00:00:09Z'), activity: 'planning' }];
  expect(shadow.textContent).toContain('agent · planning…');
  const full = 'tracing the anchor bug today';
  hud.threads = [{ ...owned('open.status', '2026-10-22T00:00:09Z'), activity: full }];
  const line = shadow.querySelector('section')!.querySelector(':scope > p')!;
  expect(line.textContent).toBe('agent · tracing the anchor bug…');
  expect(line.getAttribute('title')).toBe(full);
  expect(line.querySelector(':scope > svg')).not.toBeNull();
  const open = (): void => {
    control(shadow, '[aria-label="more"]').click();
    item(shadow, 'Edit').click();
  };
  const editing = (): HTMLTextAreaElement | undefined => boxIn(shadow);
  open();
  expect(editing()!.value).toBe('first');
  key({ key: 'Escape' }, editing());
  expect(editing()).toBeUndefined();
  open();
  type(editing()!, 'second');
  key({ key: 'Enter' }, editing());
  expect(seen.at(-1)).toEqual(['hud:edit', { id: 'e', index: 0, text: 'second' }]);
  expect(editing()).toBeUndefined();
});

test('a failed send keeps the words in their box', () => {
  const { hud, seen, shadow } = setup([thread('f', '#top')]);
  hud.select('f');
  query('hud-link-old').addEventListener('hud:reply', (event) => {
    event.preventDefault();
  });
  const area = replyArea(shadow);
  type(area, 'keep me');
  key({ key: 'Enter' }, area);
  expect([area.value, area.dataset['failed'], sessionStorage.getItem('hud:text:reply:f')]).toEqual([
    'keep me',
    'true',
    'keep me',
  ]);
  type(area, 'keep me too');
  expect(area.dataset['failed']).toBe('false');
  expect(seen).toEqual([['hud:reply', { id: 'f', text: 'keep me' }]]);
});

test('a pin does not start a drag while the picker is aiming', () => {
  const { shadow } = setup([thread('a', '#top')]);
  key({ key: 'c' });
  pointer('pointerdown', shadow.querySelector('button[data-status]')!);
  pointer('pointermove', document.body, 9);
  pointer('pointerup', document.body, 9);
  expect(document.documentElement.style.cursor).toBe('crosshair');
});

const listed = (shadow: ShadowRoot): (string | null)[] =>
  [...shadow.querySelectorAll('section')].map(
    (section) => section.querySelector(':scope > header')!.textContent,
  );
const pinned = (shadow: ShadowRoot): (string | null)[] =>
  [...shadow.querySelectorAll('button[data-status]')].map((pin) => label(pin));
const title = (shadow: ShadowRoot): string | null =>
  control(shadow, 'aside > header > span').textContent;
const views = (): unknown[] => {
  const seen: unknown[] = [];
  query('hud-link-old').addEventListener('hud:view', (event) => {
    seen.push(event.detail);
  });
  return seen;
};

test('resolved threads stay out of the list and the pins until shown; hud:view says what is shown', () => {
  const seen = views();
  const { hud, shadow } = setup([thread('a', '#top'), thread('r', 'p', { status: 'resolved' })]);
  hud.select('a');
  expect([title(shadow), listed(shadow), pinned(shadow)]).toEqual(['This page', ['1 open'], ['1']]);
  reveal(shadow);
  expect([listed(shadow), pinned(shadow)]).toEqual([
    ['1 open', '✓ resolved'],
    ['1', '✓'],
  ]);
  reveal(shadow);
  expect(listed(shadow)).toEqual(['1 open']);
  expect(seen).toEqual([
    { resolved: 'hidden', scope: 'page' },
    { resolved: 'shown', scope: 'page' },
    { resolved: 'hidden', scope: 'page' },
  ]);
});

test('hud:state carries the layer machine on mount and after every transition', () => {
  const seen: unknown[] = [];
  query('hud-link-old').addEventListener('hud:state', (event) => {
    seen.push(event.detail);
  });
  const { shadow } = setup([thread('a', '#top')]);
  funnel(shadow).click();
  expect(seen[0]).toMatchObject({ value: { menu: 'closed', panel: 'closed', pointer: 'idle' } });
  expect(seen.at(-1)).toMatchObject({ value: { menu: 'open' } });
});

test('hud:state carries the draft anchor while composing, none after cancel or send', () => {
  const drafts: unknown[] = [];
  query('hud-link-old').addEventListener('hud:state', (event) => {
    drafts.push(event.detail.draft);
  });
  const { hud, shadow } = setup();
  box(query('h1'), new DOMRect(0, 0, 100, 40));
  const aim = (): void => {
    hud.pick();
    query('h1').dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 25, clientY: 10 }));
  };
  aim();
  const anchor = { selector: '#top', x: 25, y: 25 };
  expect(drafts.at(-1)).toEqual(anchor);
  key({ key: 'Escape' }, shadow.querySelector('textarea')!);
  expect(drafts.at(-1)).toBeUndefined();
  aim();
  const area = shadow.querySelector('textarea')!;
  area.value = 'here';
  key({ key: 'Enter' }, area);
  expect([drafts[0], drafts.at(-1)]).toEqual([undefined, undefined]);
  expect(drafts).toContainEqual(anchor);
});

test('a reload while composing keeps the draft in hud:state and in the tab snapshot', () => {
  const first = setup();
  box(query('h1'), new DOMRect(0, 0, 100, 40));
  first.hud.pick();
  clickAt(query('h1'), [25, 10]);
  const read: (text: string) => { context: { aim: unknown }; value: { pointer: string } } =
    JSON.parse;
  const saved = read(sessionStorage.getItem('hud:layer')!);
  const anchor = { selector: '#top', x: 25, y: 25 };
  expect([saved.value.pointer, saved.context.aim]).toEqual(['composing', anchor]);
  first.hud.destroy();
  const drafts: unknown[] = [];
  query('hud-link-old').addEventListener('hud:state', (event) => {
    drafts.push(event.detail.draft);
  });
  setup();
  expect(drafts[0]).toEqual(anchor);
});

test('the filter menu opens from its icon; Escape, an outside click or closing the panel shuts it', () => {
  const { hud, shadow } = setup([thread('a', '#top')]);
  hud.select('a');
  const expanded = (): string | null => funnel(shadow).getAttribute('aria-expanded');
  const items = (): (string | null)[] =>
    [...control(shadow, '#menu').querySelectorAll(':scope > :not(hr)')].map(
      ({ textContent }) => textContent,
    );
  expect([expanded(), shadow.querySelector('#menu') ?? undefined]).toEqual(['false', undefined]);
  funnel(shadow).click();
  expect([expanded(), items(), control(shadow, '#menu').querySelectorAll('hr').length]).toEqual([
    'true',
    ['This page✓', 'All pages', 'Show resolved'],
    1,
  ]);
  expect(funnel(shadow).getAttribute('aria-label')).toBe('filter');
  funnel(shadow).focus();
  key({ key: 'Escape' }, funnel(shadow));
  expect([expanded(), shadow.activeElement, control(shadow, 'aside').hidden]).toEqual([
    'false',
    funnel(shadow),
    false,
  ]);
  key({ key: 'Escape' });
  expect(control(shadow, 'aside').hidden).toBe(true);
  hud.select('a');
  funnel(shadow).click();
  document.body.click();
  expect(expanded()).toBe('false');
  funnel(shadow).click();
  control(shadow, '#menu').click();
  expect(expanded()).toBe('true');
  control(shadow, '[data-id=""]').click();
  hud.select('a');
  expect(expanded()).toBe('false');
});

test('all pages lists every page, labelled by its path; one elsewhere navigates there, selected', () => {
  const assign = mock<(url: string) => void>();
  const stub = spyOn(location, 'assign').mockImplementation(assign);
  const threads = [
    thread('a', '#top'),
    thread('o', '#top', { page: '/other' }),
    thread('x', '#top', { page: '/other', status: 'resolved' }),
  ];
  const first = setup(threads);
  first.hud.select('a');
  funnel(first.shadow).click();
  control(first.shadow, '[data-focus="scope.all"]').focus();
  control(first.shadow, '[data-focus="scope.all"]').click();
  expect([
    title(first.shadow),
    listed(first.shadow),
    pinned(first.shadow),
    control(first.shadow, '[data-focus="scope.all"]').getAttribute('aria-checked'),
    first.shadow.activeElement === control(first.shadow, '[data-focus="scope.all"]'),
  ]).toEqual(['All pages', ['/ · 1 open', '/other · 1 open'], ['1'], 'true', true]);
  control(first.shadow, 'section[data-id="o"]').click();
  expect(assign.mock.calls).toEqual([['/other']]);
  expect(first.seen.at(-1)).toEqual(['hud:select', { id: 'o' }]);
  first.hud.destroy();
  const second = mount({ page: '/other', shoot, threads });
  mounted.push(second);
  const { shadowRoot } = query('hud-link-old> div');
  expect([
    title(shadowRoot!),
    control(shadowRoot!, 'aside').hidden,
    control(shadowRoot!, '[data-on="true"]').dataset['id'],
    pinned(shadowRoot!),
  ]).toEqual(['All pages', false, 'o', ['1']]);
  control(shadowRoot!, 'section[data-id="o"]').click();
  expect(assign).toHaveBeenCalledTimes(1);
  stub.mockRestore();
});

test('hiding the shown thread closes its view; the choice, not the menu, survives a remount', () => {
  const threads = [thread('a', '#top'), thread('r', 'p', { status: 'resolved' })];
  const first = setup(threads);
  reveal(first.shadow);
  first.hud.select('r');
  expect(control(first.shadow, '[data-on="true"]').dataset['id']).toBe('r');
  funnel(first.shadow).click();
  control(first.shadow, 'input').click();
  expect([
    control(first.shadow, 'aside').hidden,
    first.shadow.querySelector('[data-on="true"]') ?? undefined,
    listed(first.shadow),
  ]).toEqual([false, undefined, ['1 open']]);
  control(first.shadow, 'input').click();
  first.hud.destroy();
  const seen = views();
  const second = setup(threads);
  expect([
    funnel(second.shadow).getAttribute('aria-expanded'),
    pinned(second.shadow),
    seen,
  ]).toEqual(['false', ['1', '✓'], [{ resolved: 'shown', scope: 'page' }]]);
  funnel(second.shadow).click();
  expect(second.shadow.querySelector<HTMLInputElement>('input')!.checked).toBe(true);
});

const ago = (seconds: number): string => {
  const then = new Date(Date.now() - seconds * 1000);
  return then.toISOString();
};
const talk = (status: Thread['status'] = 'open'): Thread =>
  thread('m', '#top', {
    messages: [
      { at: ago(5 * 86_400), author: 'user', text: 'first' },
      { at: ago(3 * 3600), author: 'agent', text: 'answer' },
      { at: ago(150), author: 'user', text: 'mine' },
      { at: ago(1), author: 'user', text: 'now' },
    ],
    status,
  });
const parts = (article: Element): (string | null)[] =>
  [...article.querySelector(':scope > div')!.children].map(
    (child) =>
      child.getAttribute('aria-label') ??
      child.querySelector('[aria-label]')?.getAttribute('aria-label') ??
      child.textContent,
  );
const more = (shadow: ShadowRoot, index: number): HTMLElement =>
  control(shadow, `[data-focus="actions.${index}"]`);
const entries = (shadow: ShadowRoot): (string | null)[] =>
  [...control(shadow, '[role="menu"]').querySelectorAll('button')].map(
    ({ textContent }) => textContent,
  );

test('every message has a header row: author, time ago, and on the viewed thread its tools', () => {
  const fresh = [{ at: ago(0), author: 'agent' as const, text: 'x' }];
  const { hud, shadow } = setup([talk(), thread('o', 'p', { messages: fresh })]);
  const [, other] = [...shadow.querySelectorAll('section')];
  expect(parts(other!.querySelector('article')!)).toEqual(['agent', 'now']);
  hud.select('m');
  const articles = [...control(shadow, 'section[data-id="m"]').querySelectorAll('article')];
  expect(articles.map((article) => parts(article))).toEqual([
    ['user', '5d', 'Resolve', 'more', '×'],
    ['agent', '3h'],
    ['user', '2m', 'more'],
    ['user', 'now', 'more'],
  ]);
  expect(control(shadow, '[aria-label="Resolve"]').title).toBe('Resolve');
  expect(
    ['Resolve', 'more'].map((name) => control(shadow, `[aria-label="${name}"] svg`).nodeName),
  ).toEqual(['svg', 'svg']);
  expect(control(shadow, 'article time').title).toMatch(/^\d{4}-/u);
  control(shadow, 'article button[data-id=""]').click();
  expect(control(shadow, 'aside').hidden).toBe(true);
});

test('resolve and reopen are the first header’s toggle; Delete thread is its menu’s danger', () => {
  const { hud, seen, shadow } = setup([talk()]);
  reveal(shadow);
  hud.select('m');
  control(shadow, '[aria-label="Resolve"]').click();
  more(shadow, 0).click();
  expect(entries(shadow)).toEqual(['Edit', 'Delete thread']);
  expect(item(shadow, 'Delete thread').dataset['danger']).toBe('true');
  expect(item(shadow, 'Edit').dataset['danger']).toBeUndefined();
  item(shadow, 'Delete thread').click();
  expect(shadow.querySelector('[role="menu"]')).toBeNull();
  hud.threads = [talk('resolved')];
  control(shadow, '[aria-label="Reopen"]').click();
  expect(seen.filter(([name]) => name !== 'hud:select')).toEqual([
    ['hud:resolve', { id: 'm' }],
    ['hud:delete', { id: 'm' }],
    ['hud:reopen', { id: 'm' }],
  ]);
});

test('a message menu opens from its ···; Escape, an outside click, a choice or another menu shuts it', () => {
  const { hud, shadow } = setup([thread('a', '#top'), talk()]);
  hud.select('m');
  const expanded = (index: number): string | null =>
    more(shadow, index).getAttribute('aria-expanded');
  more(shadow, 0).click();
  expect([expanded(0), expanded(2), entries(shadow)]).toEqual([
    'true',
    'false',
    ['Edit', 'Delete thread'],
  ]);
  more(shadow, 0).focus();
  key({ key: 'Escape' }, more(shadow, 0));
  expect([expanded(0), shadow.activeElement, control(shadow, 'aside').hidden]).toEqual([
    'false',
    more(shadow, 0),
    false,
  ]);
  // a reply's menu holds only Edit, and opening it moves the open menu there
  more(shadow, 0).click();
  more(shadow, 2).click();
  expect([expanded(0), expanded(2), entries(shadow)]).toEqual(['false', 'true', ['Edit']]);
  control(shadow, '[role="menu"]').click();
  expect(expanded(2)).toBe('true');
  document.body.click();
  expect(expanded(2)).toBe('false');
  // one menu at a time: the filter's opening shuts a message's, and the reverse
  more(shadow, 3).click();
  funnel(shadow).click();
  expect([expanded(3), funnel(shadow).getAttribute('aria-expanded')]).toEqual(['false', 'true']);
  more(shadow, 3).click();
  expect([expanded(3), funnel(shadow).getAttribute('aria-expanded')]).toEqual(['true', 'false']);
  key({ key: 'Escape' }, more(shadow, 3));
  more(shadow, 2).click();
  control(shadow, '[data-id=""]').click();
  hud.select('m');
  expect(expanded(2)).toBe('false');
});

test('Edit in a message menu opens that message’s box; an agent’s first message has no Edit', () => {
  const { hud, seen, shadow } = setup([talk(), thread('a', '#top')]);
  hud.select('m');
  more(shadow, 2).click();
  item(shadow, 'Edit').click();
  expect(shadow.querySelector('[role="menu"]')).toBeNull();
  const area = boxIn(shadow)!;
  expect(area.value).toBe('mine');
  expect(parts(area.closest('article')!)).toEqual(['user', '2m', 'more']);
  type(area, 'mine, edited');
  key({ key: 'Enter' }, area);
  expect(seen.at(-1)).toEqual(['hud:edit', { id: 'm', index: 2, text: 'mine, edited' }]);
  hud.select('a');
  more(shadow, 0).click();
  expect(entries(shadow)).toEqual(['Delete thread']);
  expect(shadow.querySelectorAll('[data-focus^="actions."]')).toHaveLength(1);
});

const article = `<h1>Top</h1><p>intro</p>
<h2>Alpha <b>x</b></h2><p>words</p><img alt="Chart one"><h2>Beta</h2><p id="only">only</p>
<h2>Gamma</h2><h2>Delta</h2><svg style="display: none"></svg><table></table>
<h2>Eps</h2><p>t</p><h3>Sub</h3><figure id="deep"></figure><h2>Zeta</h2>
<button aria-label="Save now">s</button>`;

const found = (context: string): string | undefined => nearest(context)?.outerHTML.slice(0, 30);

test('nearest finds a live element from a thread’s context', () => {
  const parser = new DOMParser();
  document.body.replaceChildren(...parser.parseFromString(article, 'text/html').body.childNodes);
  expect([
    found('img "Chart one" · under "Gone"'),
    found('button "Save" · under "Gone"'),
    found('p "wor"'),
    found('p "" · under "Beta"'),
    found('div "x" · under "Beta"'),
    found('p "w" · under "Alpha x"'),
    found('p "zzz"'),
    found('garbage'),
    found('div "x" · under "Gamma"'),
    found('div "x" · under "Delta"'),
    found('div "x" · under "Eps"'),
  ]).toEqual([
    '<img alt="Chart one">',
    '<button aria-label="Save now">',
    '<p>words</p>',
    '<p id="only">only</p>',
    '<p id="only">only</p>',
    '<p>words</p>',
    undefined,
    undefined,
    '<h2>Gamma</h2>',
    '<table></table>',
    '<figure id="deep"></figure>',
  ]);
});

test('hud re-anchors a thread whose element is gone, once, after the page settles', async () => {
  const hud = mount({
    settle: 0,
    threads: [
      thread('o', 'main > s', { context: 'p "b"' }),
      thread('b', 'main > s', { context: 'p "b"', height: 20, width: 10 }),
      thread('k', '#top', { context: 'p "b"' }),
      thread('p', 'main > s', { context: 'p "b"', page: '/other' }),
      thread('n', 'main > s'),
      thread('m', 'main > s', { context: 'p "nowhere"' }),
    ],
  });
  mounted.push(hud);
  const seen: unknown[] = [];
  query('hud-link-old').addEventListener('hud:anchor', (event) => {
    seen.push(event.detail);
  });
  await frame();
  const moved = 'main > p:nth-of-type(1)';
  expect(seen).toEqual([
    { id: 'o', selector: moved, x: 50, y: 50 },
    { height: 20, id: 'b', selector: moved, width: 10, x: 50, y: 50 },
  ]);
  hud.threads = [...hud.threads];
  expect(seen).toHaveLength(2);
});

test('a tab never re-anchors a thread born after its page loaded, nor one pinned to an element id: both stay unplaced', async () => {
  // a stale tab: its page lacks the elements another tab anchored these threads to
  const hud = mount({
    settle: 0,
    threads: [
      thread('after', 'main > s', {
        context: 'p "b"',
        messages: [{ at: ago(-60), author: 'user', text: 'new' }],
      }),
      thread('id', '#gone', { context: 'p "b"' }),
      thread('under', '#gone > s', { context: 'p "b"' }),
    ],
  });
  mounted.push(hud);
  const seen: unknown[] = [];
  query('hud-link-old').addEventListener('hud:anchor', (event) => {
    seen.push(event.detail.id);
  });
  await frame();
  hud.threads = [...hud.threads];
  // an older thread on a path under an id is still looked for
  expect(seen).toEqual(['under']);
  expect(
    [...query('hud-link-old> div').shadowRoot!.querySelectorAll<HTMLElement>('#pins button')].map(
      (pin) => pin.hidden,
    ),
  ).toEqual([true, true, true]);
});

test('hud leaves a lost thread alone until the page has settled', async () => {
  const hud = mount({ threads: [thread('o', 'main > s', { context: 'p "b"' })] });
  mounted.push(hud);
  const seen: unknown[] = [];
  query('hud-link-old').addEventListener('hud:anchor', (event) => {
    seen.push(event.detail);
  });
  hud.threads = [...hud.threads];
  await frame();
  expect(seen).toEqual([]);
});

const inspectKey = 'hud:inspect:compose';
const attaching =
  (state: Record<string, unknown>, asked: unknown[] = []) =>
  ({ detail }: CustomEvent<HudEvents['context']>): void => {
    asked.push({ point: detail.point, rect: detail.rect });
    detail.attach(state);
  };

test('a point comment asks its element for state through hud:context: merged, kept with the draft, sent as inspect', () => {
  const first = setup();
  const asked: unknown[] = [];
  query('h1').addEventListener('hud:context', attaching({ alpha: 1, shared: 'h1' }, asked));
  // the event bubbles: a listener above merges its state in, the later attach winning
  query('main').addEventListener('hud:context', attaching({ beta: 2, shared: 'main' }));
  box(query('h1'), new DOMRect(0, 0, 100, 40));
  key({ key: 'c' });
  clickAt(query('h1'), [25, 10]);
  expect(asked).toEqual([{ point: { x: 25, y: 10 }, rect: undefined }]);
  first.hud.destroy();
  const second = setup();
  const area = composeArea(second.shadow);
  type(area, 'with state');
  key({ key: 'Enter' }, area);
  expect(second.seen).toEqual([
    [
      'hud:open',
      {
        inspect: { alpha: 1, beta: 2, shared: 'main' },
        selector: '#top',
        text: 'with state',
        x: 25,
        y: 25,
      },
    ],
  ]);
  expect(sessionStorage.getItem(inspectKey)).toBeNull();
});

test('a box comment asks the element holding it, with the box; no listener attaches nothing', () => {
  const { shadow } = setup();
  const asked: unknown[] = [];
  query('h1').addEventListener('hud:context', attaching({ box: true }, asked));
  dragBox();
  expect(asked).toEqual([
    { point: { x: 70, y: 30 }, rect: { height: 20, left: 10, top: 10, width: 60 } },
  ]);
  expect(JSON.parse(sessionStorage.getItem(inspectKey)!)).toEqual({ box: true });
  key({ key: 'Escape' }, composeArea(shadow));
  expect(sessionStorage.getItem(inspectKey)).toBeNull();
});

test('with no listener a comment carries no inspect; a state the tab cannot keep still rides the send', () => {
  const { seen, shadow } = setup();
  box(query('h1'), new DOMRect(0, 0, 100, 40));
  key({ key: 'c' });
  clickAt(query('h1'), [25, 10]);
  expect(sessionStorage.getItem(inspectKey)).toBeNull();
  const area = composeArea(shadow);
  type(area, 'bare');
  key({ key: 'Enter' }, area);
  expect(JSON.stringify(seen.at(-1))).not.toContain('inspect');
  const real = sessionStorage;
  const quota = {
    getItem: (name: string): string | null => real.getItem(name),
    removeItem: (name: string): void => {
      real.removeItem(name);
    },
    setItem: (name: string, value: string): void => {
      if (name === inspectKey) {
        throw new Error('quota');
      }
      real.setItem(name, value);
    },
  };
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: quota });
  query('h1').addEventListener('hud:context', attaching({ big: 1 }));
  key({ key: 'c' });
  clickAt(query('h1'), [25, 10]);
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: real });
  const again = composeArea(shadow);
  type(again, 'big');
  key({ key: 'Enter' }, again);
  expect(seen.at(-1)).toEqual([
    'hud:open',
    { inspect: { big: 1 }, selector: '#top', text: 'big', x: 25, y: 25 },
  ]);
  expect(real.getItem(inspectKey)).toBeNull();
});

test('a re-pin asks the new element and sends its state with the anchor', () => {
  const { seen } = setup([thread('a', '#top')]);
  const target = query('main p');
  box(target, new DOMRect(0, 0, 10, 10));
  target.addEventListener('hud:context', attaching({ moved: true }));
  const drop = spyOn(document, 'elementFromPoint').mockReturnValue(target);
  pointer(
    'pointerdown',
    query('hud-link-old> div').shadowRoot!.querySelector('button[data-status]')!,
  );
  pointer('pointermove', document.body, 5);
  pointer('pointerup', document.body, 5);
  drop.mockRestore();
  expect(seen.at(-1)).toEqual([
    'hud:anchor',
    { id: 'a', inspect: { moved: true }, selector: 'main > p:nth-of-type(1)', x: 50, y: 50 },
  ]);
});

test('hud re-anchoring a lost thread asks the element it lands on', async () => {
  const hud = mount({ settle: 0, threads: [thread('o', 'main > s', { context: 'p "b"' })] });
  mounted.push(hud);
  const asked: unknown[] = [];
  query('main p').addEventListener('hud:context', attaching({ homed: true }, asked));
  box(query('main p'), new DOMRect(10, 20, 100, 40));
  const seen: unknown[] = [];
  query('hud-link-old').addEventListener('hud:anchor', (event) => {
    seen.push(event.detail);
  });
  await frame();
  expect(asked).toEqual([{ point: { x: 60, y: 40 }, rect: undefined }]);
  expect(seen).toEqual([
    { id: 'o', inspect: { homed: true }, selector: 'main > p:nth-of-type(1)', x: 50, y: 50 },
  ]);
});

test('a press outside an empty compose box dismisses it; one with words, or inside it, keeps it', () => {
  const { shadow } = setup();
  const target = query('main p');
  box(target, new DOMRect(0, 0, 100, 40));
  query('hud-link-old').dispatchEvent(new CustomEvent('hud:compose', { detail: { target } }));
  const area = composeArea(shadow);
  pointer('pointerdown', area);
  type(area, 'kept');
  pointer('pointerdown', query('h1'));
  expect(shadow.querySelector('#compose')).not.toBeNull();
  type(area, ' ');
  pointer('pointerdown', query('h1'));
  expect(shadow.querySelector('#compose')).toBeNull();
});

test('a page script composes on an element, or is shown the open thread already there', () => {
  const { seen, shadow } = setup([thread('a', '#top'), thread('r', 'p', { status: 'resolved' })]);
  const host = query('hud-link-old');
  const compose = (detail: HudEvents['compose']): void => {
    host.dispatchEvent(new CustomEvent('hud:compose', { detail }));
  };
  const selects = (): number => seen.filter(([name]) => name === 'hud:select').length;
  const target = query('main p');
  const asked: unknown[] = [];
  target.addEventListener('hud:context', attaching({ via: 'try' }, asked));
  box(target, new DOMRect(0, 0, 100, 40));
  // a target in the layer, or off the page, is ignored
  compose({ target: host });
  compose({ target: document.createElement('p') });
  expect(shadow.querySelector('#compose')).toBeNull();
  compose({ target, x: 20, y: 30 });
  expect(asked).toEqual([{ point: { x: 20, y: 12 }, rect: undefined }]);
  expect(shadow.querySelector<HTMLElement>('[data-draft="true"]')!.style.left).toBe('20px');
  expect(shadow.activeElement).toBe(composeArea(shadow));
  // composing: another request waits its turn
  compose({ target: query('h1') });
  expect(selects()).toBe(0);
  const area = composeArea(shadow);
  type(area, 'try it');
  key({ key: 'Enter' }, area);
  expect(seen.at(-1)).toEqual([
    'hud:open',
    { inspect: { via: 'try' }, selector: 'main > p:nth-of-type(1)', text: 'try it', x: 20, y: 30 },
  ]);
  // an open thread is on the h1: it is shown, nothing is composed
  compose({ target: query('h1') });
  expect([
    selects(),
    shadow.querySelector('#compose') === null,
    shadow.querySelector('aside')!.hidden,
  ]).toEqual([1, true, false]);
  // the resolved thread on `p` does not hold it; the middle is the default
  compose({ target });
  expect(shadow.querySelector<HTMLElement>('[data-draft="true"]')!.style.left).toBe('50px');
});

// ─── the panel's Picture-in-Picture window ───────────────────────────────────────────────────────
type Floating = { asked: unknown[]; close: ReturnType<typeof mock>; win: Window };
const supported = (): boolean => 'documentPictureInPicture' in globalThis;
/**
A browser with Document Picture-in-Picture: a window of its own, `request` resolving it unless told otherwise.
*/
const withPip = (request?: () => Promise<unknown>): Floating => {
  const win = new Window();
  const close = mock(() => {
    // a spy: the window's close does nothing here
  });
  Reflect.set(win, 'close', close);
  const asked: unknown[] = [];
  Reflect.set(globalThis, 'documentPictureInPicture', {
    requestWindow: async (wanted: unknown): Promise<unknown> => {
      asked.push(wanted);
      return request ? request() : win;
    },
  });
  return { asked, close, win };
};
const rail = (shadow: ShadowRoot): HTMLElement => control(shadow, 'aside');
const floated = (win: Window): ShadowRoot =>
  [...win.document.body.querySelectorAll('div')].at(-1)!.shadowRoot!;
type Saved = { value: { panel: string } };
const parsed: (text: string) => Saved = JSON.parse;
const shown = (root: ShadowRoot): string | undefined =>
  root.querySelector<HTMLElement>('[data-on="true"]')?.dataset['id'];
const popOut = async (shadow: ShadowRoot): Promise<void> => {
  control(shadow, '[aria-label="pop out"]').click();
  await frame();
};
const panelOf = (): string => parsed(sessionStorage.getItem('hud:layer')!).value.panel;
const key2 = (win: Window, init: KeyboardEventInit): void => {
  win.document.body.dispatchEvent(
    new KeyboardEvent('keydown', { bubbles: true, composed: true, ...init }),
  );
};
afterEach(() => {
  Reflect.deleteProperty(globalThis, 'documentPictureInPicture');
});

test('no pop-out control without Document Picture-in-Picture', () => {
  const { hud, shadow } = setup([thread('a', '#top')]);
  hud.select('a');
  expect([supported(), shadow.querySelector('#pip') === null]).toEqual([false, true]);
  // a click that lands on the root itself, no element, selects nothing
  shadow.dispatchEvent(new Event('click'));
  expect(panelOf()).toBe('open');
});

test('pop out moves the rail into the pip window, sized to it, still working there', async () => {
  const { asked, win } = withPip();
  const { hud, seen, shadow } = setup([thread('a', '#top'), thread('b', '#dup')]);
  hud.select('a');
  box(rail(shadow), new DOMRect(0, 0, 320, 480.4));
  expect(control(shadow, '#pip > button').title).toBe('pop out');
  await popOut(shadow);
  const inside = floated(win);
  expect([asked, shadow.querySelector('aside') === null, inside.querySelector('aside')]).toEqual([
    [{ height: 480, width: 320 }],
    true,
    rail(inside),
  ]);
  expect([panelOf(), control(inside, '#pip > button').title]).toEqual(['pip', 'dock']);
  expect(inside.adoptedStyleSheets).toHaveLength(1);
  // a thread chosen in the pip rail is shown there
  const cards = [...inside.querySelectorAll<HTMLElement>('section[data-id]')];
  cards.find(({ dataset }) => dataset['id'] === 'b')!.click();
  expect([seen.at(-1), shown(inside)]).toEqual([['hud:select', { id: 'b' }], 'b']);
  // a pin picked on the page still opens its thread in the pip rail
  hud.select('a');
  expect([panelOf(), shown(inside)]).toEqual(['pip', 'a']);
  // the filter menu opens there; a click elsewhere in the window, or Escape, shuts it
  control(inside, '[aria-label="filter"]').click();
  expect(control(inside, '[aria-label="filter"]').getAttribute('aria-expanded')).toBe('true');
  win.document.body.click();
  expect(control(inside, '[aria-label="filter"]').getAttribute('aria-expanded')).toBe('false');
  control(inside, '[aria-label="filter"]').click();
  key2(win, { key: 'Escape' });
  expect(control(inside, '[aria-label="filter"]').getAttribute('aria-expanded')).toBe('false');
  // Escape with nothing else open closes the panel and the window
  key2(win, { key: 'Escape' });
  expect([panelOf(), rail(shadow).hidden]).toEqual(['closed', true]);
});

test('the dock control, the window closing and the × bring the rail home', async () => {
  const { close, win } = withPip();
  const { hud, shadow } = setup([thread('a', '#top')]);
  hud.select('a');
  await popOut(shadow);
  control(floated(win), '[aria-label="dock"]').click();
  await frame();
  expect([
    panelOf(),
    shadow.querySelector('aside'),
    shadow.querySelector('#box')!.nextElementSibling,
    close.mock.calls.length,
  ]).toEqual(['open', rail(shadow), rail(shadow), 1]);
  // the user closes the window
  await popOut(shadow);
  win.dispatchEvent(new Event('pagehide'));
  expect([panelOf(), shadow.querySelector('aside')]).toEqual(['open', rail(shadow)]);
  expect(close.mock.calls.length).toBe(2);
  // × in the window closes the panel and the window
  await popOut(shadow);
  control(floated(win), '[data-id=""]').click();
  expect([panelOf(), rail(shadow).hidden, close.mock.calls.length]).toEqual(['closed', true, 3]);
});

test('a refused window leaves the rail where it is; one that arrives late is closed', async () => {
  const refused = withPip(async () => {
    await Bun.sleep(0);
    throw new Error('denied');
  });
  const first = setup([thread('a', '#top')]);
  first.hud.select('a');
  await popOut(first.shadow);
  expect([panelOf(), rail(first.shadow).hidden, refused.close.mock.calls.length]).toEqual([
    'open',
    false,
    0,
  ]);
  first.hud.destroy();
  const arrival = Promise.withResolvers<unknown>();
  const late = withPip(async () => arrival.promise);
  const second = setup([thread('a', '#top')]);
  second.hud.select('a');
  control(second.shadow, '[aria-label="pop out"]').click();
  second.hud.select('');
  arrival.resolve(late.win);
  await frame();
  expect([panelOf(), rail(second.shadow).hidden, late.close.mock.calls.length]).toEqual([
    'closed',
    true,
    1,
  ]);
});

const gesture = (kind: 'keydown' | 'pointerdown'): void => {
  document.body.dispatchEvent(
    kind === 'keydown'
      ? new KeyboardEvent(kind, { bubbles: true, key: 'a' })
      : new Event(kind, { bubbles: true }),
  );
};
/**
A tab popped out and reloaded: the first mount floated the panel and was destroyed, the second is what the reload restored.
*/
const reloaded = async (
  refuse = false,
): Promise<ReturnType<typeof withPip> & ReturnType<typeof setup>> => {
  let fresh = false;
  const floating = withPip(async () => {
    await Promise.resolve();
    return fresh && refuse ? Promise.reject(new Error('denied')) : floating.win;
  });
  const threads = [thread('a', '#top')];
  const first = setup(threads);
  first.hud.select('a');
  await popOut(first.shadow);
  expect(panelOf()).toBe('pip');
  first.hud.destroy();
  fresh = true;
  return { ...floating, ...setup(threads) };
};

test('a reload while popped out parks the rail docked; destroy closes the window', async () => {
  const { close, shadow } = await reloaded();
  expect([
    panelOf(),
    rail(shadow).hidden,
    control(shadow, '#pip > button').title,
    close.mock.calls.length,
  ]).toEqual(['parked', false, 'click anywhere to pop back out', 1]);
  // the control's own click does not ask a second window: the gesture before it already did
  control(shadow, '#pip > button').click();
  await frame();
  expect(panelOf()).toBe('parked');
});

test.each(['pointerdown', 'keydown'] as const)(
  'the first %s after a reload pops the rail back into the window, once',
  async (kind) => {
    const { asked, win } = await reloaded();
    const before = asked.length;
    gesture(kind);
    await frame();
    expect([
      panelOf(),
      asked.length - before,
      floated(win).querySelector('aside') !== null,
    ]).toEqual(['pip', 1, true]);
    gesture(kind);
    await frame();
    expect(asked.length - before).toBe(1);
  },
);

test('a refused window after a reload leaves the rail docked open', async () => {
  const refused = await reloaded(true);
  gesture('pointerdown');
  await frame();
  expect([
    panelOf(),
    rail(refused.shadow).hidden,
    control(refused.shadow, '#pip > button').title,
  ]).toEqual(['open', false, 'pop out']);
});

test('closing a parked rail ends the wait; a gesture then asks for nothing', async () => {
  const closed = await reloaded();
  const before = closed.asked.length;
  closed.hud.select('');
  gesture('pointerdown');
  await frame();
  expect([panelOf(), closed.asked.length - before]).toEqual(['closed', 0]);
});

test('hud:threads announces the list on mount and when it changes, an agent move included, not on a render that changed none', () => {
  const heard: Thread[][] = [];
  query('hud-link-old').addEventListener('hud:threads', ({ detail }) => {
    heard.push(detail.threads);
  });
  const first = [thread('a', '#top', { state: 'open.waiting.read' })];
  const { hud, shadow } = setup(first);
  const second = [thread('b', '#top')];
  hud.threads = second;
  funnel(shadow).click();
  hud.select('b');
  expect(heard).toEqual([first, second]);
  hud.threads = first;
  act({ id: 'a', text: 'hi', type: 'reply' });
  expect(heard.map((list) => list.map(({ id }) => id))).toEqual([['a'], ['b'], ['a'], ['a']]);
  expect(heard.at(-1)![0]!.messages.at(-1)!.text).toBe('hi');
});

const linked = (served: boolean): { hud: Hud; shadow: ShadowRoot } => {
  const hud = mount({ served, shoot, threads: [thread('a', '#top')] });
  mounted.push(hud);
  hud.select('a');
  return { hud, shadow: query('hud-link-old> div').shadowRoot! };
};
const toggle = (shadow: ShadowRoot): HTMLElement => control(shadow, '#link > button');

test('a served page links to its server, the panel toggle going local only and back; the choice outlives a reload, an unserved page has none', () => {
  const states: unknown[] = [];
  query('hud-link-old').addEventListener('hud:state', ({ detail }) => {
    states.push(typeof detail.value === 'string' ? detail.value : detail.value['link']);
  });
  const { hud, shadow } = linked(true);
  const look = (): unknown[] => [
    hud.link,
    toggle(shadow).getAttribute('aria-label'),
    toggle(shadow).getAttribute('aria-pressed'),
    toggle(shadow).title,
  ];
  expect(look()).toEqual(['server', 'connected', 'false', 'connected: click to go local only']);
  toggle(shadow).click();
  expect(look()).toEqual(['local', 'local only', 'true', 'local only: click to reconnect']);
  expect(states.slice(-1)).toEqual(['local']);
  // a reload restores the choice on a served page
  mounted.pop()!.destroy();
  const again = linked(true);
  expect(again.hud.link).toBe('local');
  mounted.pop()!.destroy();
  // an unserved page is local for good, whatever the tab kept, and has no toggle
  const alone = linked(false);
  expect(alone.hud.link).toBe('static');
  expect(alone.shadow.querySelector('#link')).toBeNull();
  mounted.pop()!.destroy();
  // and a served page after it starts connected again
  const back = linked(true);
  expect(back.hud.link).toBe('server');
  toggle(back.shadow).click();
  toggle(back.shadow).click();
  expect(back.hud.link).toBe('server');
});

// ─── a shell: the layer in this document, the page in a frame ────────────────────────────────────
const sheet = '<h1 id="top">a</h1><p>b</p><hud-link-old server></hud-link-old>';
type Heard = [name: string, detail: unknown];

/**
Load `html` into `pane` as its next page; `before` meets the document ahead of its load event, as a page's own script does.
*/
const turn = async (
  pane: HTMLIFrameElement,
  html: string,
  before?: (page: Document) => void,
): Promise<Document> => {
  const { promise, resolve: done } = Promise.withResolvers<Event>();
  pane.addEventListener('load', done, { once: true });
  Object.assign(pane, { srcdoc: html });
  document.body.append(pane);
  before?.(pane.contentDocument!);
  await promise;
  return pane.contentDocument!;
};

/**
A layer mounted over a frame, then the frame's first page: what the shell's client does.
*/
const framed = async (
  threads: Thread[] = [],
  before?: (page: Document) => void,
): Promise<{ hud: Hud; page: Document; pane: HTMLIFrameElement; shadow: ShadowRoot }> => {
  const pane = document.createElement('iframe');
  const hud = mount({ frame: pane, settle: 0, shoot, threads });
  mounted.push(hud);
  const page = await turn(pane, sheet, before);
  return { hud, page, pane, shadow: query('hud-link-old> div').shadowRoot! };
};
const there = (id: string, selector: string, rest: Partial<Thread> = {}): Thread =>
  thread(id, selector, { page: 'srcdoc', ...rest });
const hearing = (target: EventTarget, heard: Heard[], names: string[]): void => {
  for (const name of names) {
    target.addEventListener(name, (event) => {
      const detail: unknown = Reflect.get(event, 'detail');
      heard.push([name, detail]);
    });
  }
};

test('under a shell the page is the frame’s: its path, its elements under the pins, its scroll, its keys and its picker', async () => {
  const { hud, page, pane, shadow } = await framed([there('a', '#top'), thread('else', '#top')]);
  const heading = page.querySelector('h1')!;
  const pins = (): HTMLElement[] => [
    ...shadow.querySelectorAll<HTMLElement>('button[data-status]'),
  ];
  const seen: Heard[] = [];
  hearing(query('hud-link-old'), seen, ['hud:open', 'hud:anchor']);
  expect([hud.page, pins().map((pin) => label(pin))]).toEqual(['srcdoc', ['1']]);
  // a change in the frame's document, then a scroll of its window, move the pin
  box(heading, new DOMRect(0, 100, 100, 40));
  heading.append('!');
  await frame();
  expect([pins()[0]!.style.left, pins()[0]!.style.top]).toEqual(['50px', '120px']);
  box(heading, new DOMRect(0, 60, 100, 40));
  page.dispatchEvent(new Event('scroll'));
  await frame();
  expect(pins()[0]!.style.top).toBe('80px');
  // `c` pressed in the frame aims there: its cursor, its element outlined, its click the comment
  heading.addEventListener('hud:context', attaching({ lit: true }));
  key({ key: 'c' }, page.body);
  pointer('pointermove', heading);
  expect([
    page.documentElement.style.cursor,
    document.documentElement.style.cursor === 'crosshair',
    control(shadow, '#box').style.width,
  ]).toEqual(['crosshair', false, '100px']);
  clickAt(heading, [25, 70]);
  type(composeArea(shadow), 'in the frame');
  key({ key: 'Enter' }, composeArea(shadow));
  // a box dragged in the frame is painted from the frame's window, and the click after it swallowed there
  key({ key: 'c' }, page.body);
  pointer('pointerdown', heading, [10, 70]);
  pointer('pointermove', heading, [60, 90]);
  pointer('pointerup', heading, [60, 90]);
  const click = new MouseEvent('click', { bubbles: true, cancelable: true });
  expect([heading.dispatchEvent(click), scenes]).toEqual([false, [pane.contentWindow]]);
  key({ key: 'Escape' }, composeArea(shadow));
  // a pin dragged off the layer is dropped on the frame's element under the pointer
  const paragraph = page.querySelector('p')!;
  box(paragraph, new DOMRect(0, 0, 10, 10));
  const drop = spyOn(page, 'elementFromPoint').mockReturnValue(paragraph);
  pointer('pointerdown', pins()[0]!);
  pointer('pointermove', page.body, 5);
  pointer('pointerup', page.body, 5);
  drop.mockRestore();
  expect(seen).toEqual([
    [
      'hud:open',
      {
        inspect: { lit: true },
        selector: '#top',
        shot: undefined,
        text: 'in the frame',
        x: 25,
        y: 25,
      },
    ],
    ['hud:anchor', { id: 'a', inspect: undefined, selector: 'p', x: 50, y: 50 }],
  ]);
  // a thread of another page takes the frame there, not the tab
  const [go, away] = [pane.contentWindow!.location, location].map((place) =>
    spyOn(place, 'assign').mockReturnValue(),
  );
  hud.select('else');
  expect([go!.mock.calls, away!.mock.calls]).toEqual([[['/']], []]);
  // Escape in the frame closes the panel
  key({ key: 'Escape' }, page.body);
  expect(shadow.querySelector('aside')!.hidden).toBe(true);
});

test('a framed page’s own <hud-link-old> is told what the host is told, and asks as the host is asked', async () => {
  const told: Heard[] = [];
  const outbound = ['hud:threads', 'hud:state', 'hud:view', 'hud:select'];
  const { hud, page, pane, shadow } = await framed([there('a', '#top')], (next) => {
    hearing(next, told, outbound);
  });
  const port = page.querySelector('hud-link-old')!;
  const names = (): string[] => told.splice(0).map(([name]) => name);
  // at its load the page hears what a mount says, whatever it missed before it was there
  expect(names()).toEqual(['hud:threads', 'hud:state', 'hud:view']);
  const hosted: Heard[] = [];
  hearing(query('hud-link-old'), hosted, outbound);
  hud.threads = [...hud.threads, there('b', 'p')];
  expect([told, hosted]).toEqual([
    [['hud:threads', { threads: hud.threads }]],
    [['hud:threads', { threads: hud.threads }]],
  ]);
  // the page's requests, dispatched on its own element in its own document
  const request = (name: string, detail: unknown): boolean =>
    port.dispatchEvent(new CustomEvent(name, { cancelable: true, detail }));
  request('hud:show', { id: 'b' });
  expect([names().includes('hud:select'), shadow.querySelector('aside')!.hidden]).toEqual([
    true,
    false,
  ]);
  expect([
    request('hud:agent', { id: 'nope', type: 'read' }),
    request('hud:agent', { id: 'b', text: 'on it', type: 'status' }),
    hud.threads[1]!.state,
  ]).toEqual([false, true, 'open.status']);
  const urls: string[] = [];
  request('hud:paint', {
    done: (url: string): void => {
      urls.push(url);
    },
    rect: { height: 9, left: 1, top: 2, width: 8 },
  });
  await frame();
  expect([urls, scenes]).toEqual([[png], [pane.contentWindow]]);
  request('hud:compose', { target: page.body });
  expect(composeArea(shadow).placeholder).toBe('comment');
  // a target that already carries an open thread shows it instead
  key({ key: 'Escape' }, composeArea(shadow));
  request('hud:compose', { target: page.querySelector('h1')! });
  expect(shadow.querySelector<HTMLElement>('[data-on="true"]')!.dataset['id']).toBe('a');
});

test('each load of the frame is the next page: the last is let go and lost threads looked for again, the layer and a half-typed comment staying', async () => {
  const lost = there('o', 'body > s', { context: 'p "b"' });
  const { hud, page, pane, shadow } = await framed([lost, thread('home', '#top')]);
  const anchors: unknown[] = [];
  query('hud-link-old').addEventListener('hud:anchor', ({ detail }) => {
    anchors.push(detail.selector);
  });
  await frame();
  expect(anchors).toEqual(['p']);
  key({ key: 'c' }, page.body);
  clickAt(page.querySelector('h1')!, [0, 0]);
  const area = composeArea(shadow);
  type(area, 'half');
  // the reload: a new document in the same frame
  const told: Heard[] = [];
  const next = await turn(pane, `<h2>new</h2>${sheet}`, (fresh) => {
    hearing(fresh, told, ['hud:threads']);
  });
  expect([composeArea(shadow), area.value, next === page]).toEqual([area, 'half', false]);
  expect(told).toEqual([['hud:threads', { threads: hud.threads }]]);
  // the page gets its time to draw again, and its lost thread is looked for again
  await frame();
  expect(anchors).toEqual(['p', 'p']);
  // the old document's keys are no longer the layer's; the new one's are
  key({ key: 'Escape' }, area);
  key({ key: 'c' }, page.body);
  expect(next.documentElement.style.cursor).toBe('');
  key({ key: 'c' }, next.body);
  expect(next.documentElement.style.cursor).toBe('crosshair');
  key({ key: 'c' }, next.body);
  // a page with no <hud-link-old> of its own (an image, a drawing) is still pinned; only the host hears
  const bare = await turn(pane, '<p id="gone">bare</p>');
  expect([hud.page, shadow.querySelectorAll('button[data-status]').length]).toEqual(['srcdoc', 1]);
  expect(bare.querySelector('hud-link-old')).toBeNull();
  // a frame with no document to show (another origin's) leaves the layer on its own, the tab's path the page
  pane.remove();
  pane.dispatchEvent(new Event('load'));
  expect([hud.page, label(shadow.querySelector('button[data-status]')!)]).toEqual(['/', '1']);
});
