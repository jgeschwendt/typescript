import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { paint } from './shot.js';

const page = `<script>1</script><hud-link>layer</hud-link><div id="fixed" style="position:fixed;left:5px;top:6px">f</div>
<input id="text" value="a"><input id="box" type="checkbox"><textarea>old</textarea>
<select><option>a</option><option selected>b</option></select>
<img src="http://x.test/p.png" srcset="p.png 2x" sizes="10px"><img src="data:image/png;base64,AA==">
<img src="http://x.test/FAIL.png"><canvas id="good"></canvas><canvas id="bad"></canvas><video></video><iframe></iframe>
<div id="scroller" style="overflow:auto">scrolled</div><div id="still">still</div>
<div id="stuck" style="position:sticky;top:0">s</div><div id="bare">b</div>
<p id="face" style="background-image:url(http://x.test/bg.png);font-family:Plex, 'Other', Cross">words<!-- c --></p>
<svg><rect></rect></svg><main id="centred" style="margin-left:0px;margin-right:0px">c</main><i>BREAK</i>`;
const sheets = `@font-face{font-family:Plex;src:url(plex.woff2) format("woff2"),url(plex.ttf)}
@font-face{font-family:Other;src:url(other.ttf);font-weight:700;font-style:italic}
@font-face{font-family:Unused;src:url(unused.ttf)}
@font-face{font-family:Gone;src:url(FAIL.ttf)}`;
const crossed = '@font-face{font-family:Cross;src:url(cross.woff2) format("woff2")}';
const loaded: string[] = [];
const drawn: unknown[] = [];
const fate = { broken: false };

/**
happy-dom's computed style is not iterable: this one lists the inline declarations, gives `#still` a `::before`, and makes `#bare` sticky from a sheet, with no style attribute of its own.
*/
const view = (element: Element, pseudo?: string): object => {
  const { style } = element instanceof HTMLElement ? element : document.body;
  const names = Array.from({ length: style.length }, (_unused, index) => style.item(index));
  return {
    [Symbol.iterator]: () => names[Symbol.iterator](),
    backgroundColor: style.backgroundColor,
    backgroundImage: style.backgroundImage,
    content: pseudo === '::before' && element.id === 'still' ? '"★"' : '',
    fontFamily: style.fontFamily,
    getPropertyValue: (name: string) => style.getPropertyValue(name),
    position: element.id === 'bare' ? 'sticky' : style.position,
  };
};

/**
The least of an Image: it loads, or errors when the clone holds BREAK and the test says so.
*/
class Pixels {
  private readonly listeners = new Map<string, (kind: string) => void>();

  private source = '';

  public addEventListener(kind: string, listener: (kind: string) => void): void {
    this.listeners.set(kind, listener);
  }

  public get src(): string {
    return this.source;
  }

  public set src(value: string) {
    this.source = value;
    loaded.push(decodeURIComponent(value));
    const kind = value.includes('BREAK') && fate.broken ? 'error' : 'load';
    queueMicrotask(() => {
      this.listeners.get(kind)?.(kind);
    });
  }
}

const failure = async (promise: Promise<unknown>): Promise<unknown> => {
  try {
    return await promise;
  } catch (error) {
    return error;
  }
};

const get = fetch;
const grid = (rule: string): CSSStyleSheet => {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(rule);
  return sheet;
};

beforeAll(() => {
  GlobalRegistrator.register({
    settings: { enableIframePageLoading: true },
    url: 'http://x.test/',
  });
  const parser = new DOMParser();
  document.body.replaceChildren(...parser.parseFromString(page, 'text/html').body.childNodes);
  document.body.style.background = 'rgb(1, 2, 3)';
  Object.assign(globalThis, {
    Image: Pixels,
    fetch: async (url: string) => {
      await Bun.sleep(0);
      if (url.includes('FAIL')) {
        throw new Error('offline');
      }
      return new Response(url.endsWith('cross.css') ? crossed : 'bytes');
    },
  });
  Object.assign(HTMLCanvasElement.prototype, {
    getContext: (): object => ({
      drawImage: (...rest: unknown[]): void => {
        drawn.push(rest);
      },
    }),
    toDataURL: () => 'data:image/png;base64,PAINT',
  });
  Object.assign(document.querySelector('#fixed')!, {
    getBoundingClientRect: () => new DOMRect(5, 6, 1, 1),
  });
  // a sticky box sits 30px below its place in the flow while stuck, back in its place once unstuck
  for (const [id, left] of [
    ['stuck', 7],
    ['bare', 9],
  ] as const) {
    const box = document.querySelector(`#${id}`)!;
    Object.assign(box, {
      getBoundingClientRect: () =>
        new DOMRect(left, (box.getAttribute('style') ?? '').includes('static') ? 10 : 40, 1, 1),
    });
  }
  // a Chrome that resolves an auto margin to 0px yet keeps `auto` in Typed OM; the rest have no Typed OM, as Firefox
  Object.assign(document.querySelector('#centred')!, {
    computedStyleMap: () => new Map([['margin-left', 'auto']]),
  });
  Object.assign(document.querySelector('#text')!, { value: 'typed' });
  Object.assign(document.querySelector('#box')!, { checked: true });
  Object.assign(document.querySelector('textarea')!, { value: 'new' });
  Object.assign(document.querySelector('#scroller')!, { scrollLeft: 3, scrollTop: 4 });
  Object.assign(document.querySelector('#bad')!, {
    toDataURL: () => {
      throw new Error('tainted');
    },
  });
  Object.defineProperty(document, 'styleSheets', {
    configurable: true,
    value: [
      grid(sheets),
      {
        get cssRules(): never {
          throw new Error('cross-origin');
        },
        href: 'http://x.test/cross.css',
      },
      {
        get cssRules(): never {
          throw new Error('cross-origin');
        },
        href: 'http://x.test/FAIL.css',
      },
    ],
  });
  Object.assign(globalThis, { getComputedStyle: view });
});
afterAll(async () => {
  Object.assign(globalThis, { fetch: get });
  await GlobalRegistrator.unregister();
});

test('the box shot paints the page with its live state: cloned, styles inlined, drawn through an svg onto a canvas and cropped to the box; hud, scripts and fonts it does not use are left out', async () => {
  const url = await paint({ height: 20.4, left: 10, top: 12, width: 100.2 }, { scale: 2 });
  const [svg = ''] = loaded;
  expect(url).toBe('data:image/png;base64,PAINT');
  expect(drawn).toHaveLength(1);
  expect(svg).toContain('width="200" height="40" viewBox="10 12 100 20"');
  for (const part of [
    'value="typed"',
    'checked=""',
    '>new</textarea>',
    'selected=""',
    'position:absolute;left:5px;top:6px',
    'position:relative;left:0px;top:30px',
    'translate(-3px,-4px)',
    'src="data:image/png;base64,PAINT"',
    'background-image:url(&quot;data:text/plain',
    '@font-face{font-family:Plex',
    'font-weight:700;font-style:italic',
    '@font-face{font-family:Cross',
    '★',
    '<rect',
    'background:rgb(1, 2, 3)',
    'margin-left:auto;margin-right:0px',
  ]) {
    expect(svg).toContain(part);
  }
  for (const part of ['layer', 'srcset', 'Unused', 'Gone', '<script', '<iframe']) {
    expect(svg).not.toContain(part);
  }
  // unsticking for the measure leaves each box's own style as it was
  expect(document.querySelector('#stuck')!.getAttribute('style')).toBe('position:sticky;top:0');
  expect(document.querySelector('#bare')!.hasAttribute('style')).toBe(false);
});

test('a box shot the browser cannot draw rejects, and a transparent page paints on white', async () => {
  document.body.style.background = '';
  loaded.length = 0;
  fate.broken = true;
  expect(await failure(paint({ height: 1, left: 0, top: 0, width: 1 }))).toBe('error');
  expect(loaded[0]).toContain('background:#fff');
});
