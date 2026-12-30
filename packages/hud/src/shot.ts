// The box shot, by hand: the page under a box comment painted as it looks at the release, live form state and all. The
// DOM is cloned with its computed styles inlined, drawn through an SVG `foreignObject` onto a canvas, and cropped. The
// page is the view's, a frame's included: its nodes are read with its own window's classes, never this one's.
import type { View } from './view.js';

/**
A rectangle of the viewport, in CSS pixels: where a box comment was drawn.
*/
type Rect = Pick<DOMRect, 'height' | 'left' | 'top' | 'width'>;

/**
How a shot is taken: of the `window`'s viewport (this one's by default, a frame's for a framed page), at `scale` device pixels to the CSS pixel (the screen's by default).
*/
type Lens = Partial<Pick<View, 'window'>> & { scale?: number };

/**
What paints the `rect` of a page's viewport as a PNG data URL: `paint` on a page, a stub in a test, which cannot paint.
*/
type Shoot = (rect: Rect, lens?: Lens) => Promise<string>;

/**
Where a paint is gathered: the font families the clone uses, the fetches that inline its images, and the page's `window`.
*/
type Job = { families: Set<string>; tasks: Promise<unknown>[]; window: typeof globalThis };

/**
What is never drawn: scripts and the like, and hud's own elements.
*/
const idle = new Set([
  'HUD-LINK',
  'LINK',
  'META',
  'NOSCRIPT',
  'SCRIPT',
  'SOURCE',
  'STYLE',
  'TEMPLATE',
  'TITLE',
]);

/**
A background colour that paints nothing.
*/
const transparent = new Set(['', 'rgba(0, 0, 0, 0)', 'transparent']);

/**
A pseudo-element's quoted `content`; each pattern finds its text in the group `text`.
*/
const quoted = /^"(?<text>.*)"$/su;

/**
A font face's WOFF2 file, the one preferred.
*/
const woff2 = /url\(["']?(?<text>[^"')]+)["']?\)\s*format\(["']?woff2/u;

/**
A font face's first file, of any format.
*/
const anyFont = /url\(["']?(?<text>[^"')]+)["']?\)/u;

/**
A background image's first URL.
*/
const backdrop = /url\("?(?<text>[^")]+)"?\)/u;

/**
The margins Typed OM may know are `auto`.
*/
const margins = new Set([
  'margin-block-end',
  'margin-block-start',
  'margin-bottom',
  'margin-inline-end',
  'margin-inline-start',
  'margin-left',
  'margin-right',
  'margin-top',
]);

/**
The text `pattern` finds in `text`, undefined for none.
*/
const found = (pattern: RegExp, text: string): string | undefined => {
  const { text: hit } = pattern.exec(text)?.groups ?? {};
  return hit;
};

/**
The file at `url` as a data URL.
*/
const toData = async (url: string): Promise<string> => {
  const response = await fetch(url);
  const blob = await response.blob();
  return new Promise((done) => {
    const reader = new FileReader();
    reader.addEventListener('loadend', () => {
      done(typeof reader.result === 'string' ? reader.result : '');
    });
    reader.readAsDataURL(blob);
  });
};

/**
Hand `apply` the data URL of `url`; a fetch that fails leaves the clone as it was.
*/
const applied = async (url: string, apply: (data: string) => void): Promise<void> => {
  try {
    apply(await toData(url));
  } catch {
    // offline or refused: the picture stays blank
  }
};

/**
`source`'s computed style as declarations; an `auto` margin stays `auto` where Typed OM can tell (not Firefox), since some Chrome builds resolve it to 0px and the clone would lose its centring.
*/
const styleOf = (computed: CSSStyleDeclaration, source?: Element): string => {
  const map = source && 'computedStyleMap' in source ? source.computedStyleMap() : undefined;
  return [...computed]
    .map((name) => {
      const value =
        margins.has(name) && map?.get(name)?.toString() === 'auto'
          ? 'auto'
          : computed.getPropertyValue(name);
      return `${name}:${value};`;
    })
    .join('');
};

/**
Fetch `url` into a data URL for `apply`, unless it is one already; a failed fetch leaves the clone as it was.
*/
const inline = (job: Job, url: string, apply: (data: string) => void): void => {
  if (url !== '' && !url.startsWith('data:')) {
    job.tasks.push(applied(url, apply));
  }
};

/**
A sticky box's shift from its place in the flow, as a relative offset: its rect stuck, against its rect with sticking turned off for the moment it takes to measure.
*/
const stuck = (source: Element): string => {
  const { left, top } = source.getBoundingClientRect();
  const style = source.getAttribute('style');
  source.setAttribute('style', `${style ?? ''};position:static !important`);
  const flow = source.getBoundingClientRect();
  source.setAttribute('style', style ?? '');
  if (style === null) {
    source.removeAttribute('style');
  }
  return `position:relative;left:${left - flow.left}px;top:${top - flow.top}px;right:auto;bottom:auto;`;
};

/**
Where a box drawn apart from the scroll goes, since the clone's page is one unscrolled sheet: a fixed box absolutely where it sits, its rect already holding its margin and transform; a sticky box moved from its place in the flow by as far as sticking has carried it, read by unsticking it for a moment and putting its style back.
*/
const pinned = ({ window }: Job, source: Element, computed: CSSStyleDeclaration): string => {
  if (computed.position === 'fixed') {
    const { left, top } = source.getBoundingClientRect();
    return `position:absolute;left:${left + window.scrollX}px;top:${top + window.scrollY}px;right:auto;bottom:auto;margin:0;transform:none;`;
  }
  return computed.position === 'sticky' ? stuck(source) : '';
};

/**
Whether `source` paints what the clone cannot: a frame or a video, drawn as a blank box.
*/
const isHollow = ({ window }: Job, source: Element): boolean =>
  source instanceof window.HTMLIFrameElement || source instanceof window.HTMLVideoElement;

/**
The empty copy of `source`: a canvas becomes the image of its pixels, a frame or video a blank box.
*/
const shell = (job: Job, source: Element): Element => {
  if (source instanceof job.window.HTMLCanvasElement) {
    const image = document.createElement('img');
    try {
      image.src = source.toDataURL();
    } catch {
      // tainted: left blank
    }
    return image;
  }
  const copy = isHollow(job, source)
    ? document.createElement('div')
    : document.createElementNS(source.namespaceURI, source.localName);
  for (const { name, value } of source.attributes) {
    copy.setAttribute(name, value);
  }
  return copy;
};

/**
What the user has typed or picked is not in the markup: copy it in.
*/
const typed = ({ window }: Job, source: Element, copy: Element): void => {
  if (source instanceof window.HTMLInputElement) {
    copy.setAttribute('value', source.value);
    copy.toggleAttribute('checked', source.checked);
  } else if (source instanceof window.HTMLTextAreaElement) {
    copy.textContent = source.value;
  } else if (source instanceof window.HTMLOptionElement) {
    copy.toggleAttribute('selected', source.selected);
  }
};

/**
Inline the pictures a copy draws: an image's source and a background image's first URL.
*/
const pictures = (job: Job, source: Element, copy: Element): void => {
  if (source instanceof job.window.HTMLImageElement) {
    copy.removeAttribute('srcset');
    copy.removeAttribute('sizes');
    inline(job, source.currentSrc || source.src, (data) => {
      copy.setAttribute('src', data);
    });
  }
  const { backgroundImage } = job.window.getComputedStyle(source);
  inline(job, found(backdrop, backgroundImage) ?? '', (data) => {
    copy.setAttribute('style', `${copy.getAttribute('style')};background-image:url("${data}")`);
  });
};

/**
A pseudo-element of `source` that says words, as a span; none for one that does not.
*/
const pseudo = ({ window }: Job, source: Element, which: '::after' | '::before'): Element[] => {
  const computed = window.getComputedStyle(source, which);
  const words = found(quoted, computed.content);
  if (words === undefined) {
    return [];
  }
  const span = document.createElement('span');
  span.setAttribute('style', styleOf(computed));
  span.textContent = words;
  return [span];
};

/**
A scrolled box shows its children shifted by how far it has scrolled.
*/
const scrolled = (source: Element, copy: Element, children: Node[]): void => {
  const { scrollLeft, scrollTop } = source;
  if (scrollLeft === 0 && scrollTop === 0) {
    copy.append(...children);
    return;
  }
  const shifter = document.createElement('div');
  shifter.setAttribute('style', `transform:translate(${-scrollLeft}px,${-scrollTop}px)`);
  shifter.append(...children);
  copy.append(shifter);
};

/**
An element's shell with its computed style, fonts, typed state and pictures copied on.
*/
const dressed = (job: Job, node: Element): Element => {
  const computed = job.window.getComputedStyle(node);
  const copy = shell(job, node);
  copy.setAttribute('style', styleOf(computed, node) + pinned(job, node, computed));
  for (const family of computed.fontFamily.split(',')) {
    job.families.add(family.replaceAll(/["']/gu, '').trim());
  }
  typed(job, node, copy);
  pictures(job, node, copy);
  return copy;
};

/**
The clone of one node, as a list: none for what is never drawn, its styles inlined as they computed.
*/
const twin = (node: Node, job: Job): Node[] => {
  if (node instanceof job.window.Text) {
    return [document.createTextNode(node.data)];
  }
  if (!(node instanceof job.window.Element) || idle.has(node.tagName)) {
    return [];
  }
  const copy = dressed(job, node);
  if (
    !(
      node instanceof job.window.HTMLCanvasElement ||
      node instanceof job.window.HTMLTextAreaElement ||
      isHollow(job, node)
    )
  ) {
    scrolled(node, copy, [
      ...pseudo(job, node, '::before'),
      ...[...node.childNodes].flatMap((child) => twin(child, job)),
      ...pseudo(job, node, '::after'),
    ]);
  }
  return [copy];
};

/**
A cross-origin sheet's rules, fetched again to read them.
*/
const fetched = async (href: string): Promise<CSSRule[]> => {
  const sheet = new CSSStyleSheet();
  const response = await fetch(href);
  await sheet.replace(await response.text());
  return [...sheet.cssRules];
};

/**
A sheet's rules; a cross-origin sheet is fetched again to read them, and one that cannot be has none.
*/
const rulesOf = async (sheet: CSSStyleSheet): Promise<CSSRule[]> => {
  try {
    return [...sheet.cssRules];
  } catch {
    const [outcome] = await Promise.allSettled([fetched(sheet.href ?? '')]);
    return outcome.status === 'fulfilled' ? outcome.value : [];
  }
};

/**
A font family's name without its quotes.
*/
const unquote = (value: string): string => value.replaceAll(/["']/gu, '').trim();

/**
The web fonts the clone uses, as @font-face rules with their files inline: each sheet's faces, each with the URL its file is read against, the used ones fetched; one whose file fails is left out.
*/
const fonts = async ({ families, window }: Job): Promise<string> => {
  /**
  A web font the page declares, and the URL its file is read against.
  */
  type Face = [rule: CSSFontFaceRule, base: string];
  // a sheet fetched again is this window's, the page's own the page window's
  const isFace = (rule: CSSRule): rule is CSSFontFaceRule =>
    rule instanceof CSSFontFaceRule || rule instanceof window.CSSFontFaceRule;
  const sheets = await Promise.all(
    [...window.document.styleSheets].map(async (sheet): Promise<Face[]> => {
      const rules = await rulesOf(sheet);
      return rules.flatMap((rule): Face[] =>
        isFace(rule) ? [[rule, sheet.href ?? window.location.href]] : [],
      );
    }),
  );
  const used = sheets
    .flat()
    .filter(([{ style }]) => families.has(unquote(style.getPropertyValue('font-family'))));
  const settled = await Promise.allSettled(
    used.map(async ([{ style }, base]): Promise<string> => {
      const source = style.getPropertyValue('src');
      const { href } = new URL(found(woff2, source) ?? found(anyFont, source) ?? '', base);
      const data = await toData(href);
      return `@font-face{font-family:${style.getPropertyValue('font-family')};font-weight:${style.getPropertyValue('font-weight') || 'normal'};font-style:${style.getPropertyValue('font-style') || 'normal'};src:url(${data});}`;
    }),
  );
  return settled
    .flatMap((outcome) => (outcome.status === 'fulfilled' ? [outcome.value] : []))
    .join('');
};

/**
The page's own background: the root's or the body's, white where both are transparent.
*/
const colour = ({ window }: Job): string =>
  [window.document.documentElement, window.document.body]
    .map((element) => window.getComputedStyle(element).backgroundColor)
    .find((value) => !transparent.has(value)) ?? '#fff';

/**
The whole page as one sheet at its own size, the clone in it, ready to serialize.
*/
const sheetOf = (job: Job, tree: Node[], css: string): string => {
  const { body, documentElement } = job.window.document;
  const page = document.createElement('div');
  const width = Math.max(documentElement.scrollWidth, body.scrollWidth);
  const height = Math.max(documentElement.scrollHeight, body.scrollHeight);
  const style = document.createElement('style');
  style.textContent = css;
  page.setAttribute(
    'style',
    `position:relative;overflow:hidden;width:${width}px;height:${height}px;background:${colour(job)}`,
  );
  page.append(style, ...tree);
  const serializer = new XMLSerializer();
  return `<foreignObject x="0" y="0" width="${width}" height="${height}">${serializer.serializeToString(page)}</foreignObject>`;
};

/**
The image at `source`, once it has loaded; rejects when the browser cannot draw it.
*/
const decode = async (source: string): Promise<HTMLImageElement> => {
  const image = new Image();
  const loaded = new Promise((done, fail) => {
    image.addEventListener('load', done, { once: true });
    image.addEventListener('error', fail, { once: true });
  });
  image.src = source;
  await loaded;
  return image;
};

/**
A PNG data URL of the `rect` of the `window`'s viewport (this one's by default, a frame's for a framed page) as the page looks now, live form state and all, at `scale` device pixels to the CSS pixel. The clone is taken before the first await, so the page is caught at the call; cross-origin images without CORS, frames inside the page, video and shadow DOM come out blank.
*/
const paint: Shoot = async (rect, { scale = devicePixelRatio, window: page = globalThis } = {}) => {
  const job: Job = { families: new Set(), tasks: [], window: page };
  const tree = twin(page.document.body, job);
  const css = await fonts(job);
  await Promise.all(job.tasks);
  const [width, height] = [Math.round(rect.width), Math.round(rect.height)];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width * scale}" height="${height * scale}" viewBox="${rect.left + page.scrollX} ${rect.top + page.scrollY} ${width} ${height}">${sheetOf(job, tree, css)}</svg>`;
  const image = await decode(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  const canvas = Object.assign(document.createElement('canvas'), {
    height: Math.round(height * scale),
    width: Math.round(width * scale),
  });
  canvas.getContext('2d')?.drawImage(image, 0, 0);
  return canvas.toDataURL('image/png');
};

export { type Lens, type Rect, type Shoot, paint };
