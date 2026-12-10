type Rect = Pick<DOMRect, 'height' | 'left' | 'top' | 'width'>;
/**
The window a page lives in: the tab's own, or the frame's when a shell document holds the layer. Its constructors are its realm's, so a node of the page is tested against them.
*/
type View = typeof globalThis;
/**
Where a paint is gathered: the font families the clone uses, the fetches that inline its images, and the page's window.
*/
type Job = { families: Set<string>; tasks: Promise<unknown>[]; view: View };
type Face = [rule: CSSFontFaceRule, base: string];

// never drawn: scripts and the like, and the layer itself
const idle = new Set([
  'HUD-LINK-OLD',
  'LINK',
  'META',
  'NOSCRIPT',
  'SCRIPT',
  'SOURCE',
  'STYLE',
  'TEMPLATE',
  'TITLE',
]);
const transparent = new Set(['', 'rgba(0, 0, 0, 0)', 'transparent']);
// each finds its text in the group `text`
const quoted = /^"(?<text>.*)"$/su;
const woff2 = /url\(["']?(?<text>[^"')]+)["']?\)\s*format\(["']?woff2/u;
const anyFont = /url\(["']?(?<text>[^"')]+)["']?\)/u;
const backdrop = /url\("?(?<text>[^")]+)"?\)/u;

const found = (pattern: RegExp, text: string): string | undefined =>
  pattern.exec(text)?.groups?.['text'];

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
A fixed box is placed absolutely where it sits, since the clone's page is one tall sheet; its rect already holds its margin and transform.
*/
const fixed = (source: Element, computed: CSSStyleDeclaration, view: View): string => {
  if (computed.position !== 'fixed') {
    return '';
  }
  const { left, top } = source.getBoundingClientRect();
  return `position:absolute;left:${left + view.scrollX}px;top:${top + view.scrollY}px;right:auto;bottom:auto;margin:0;transform:none;`;
};

const hollow = (source: Element, view: View): boolean =>
  source instanceof view.HTMLIFrameElement || source instanceof view.HTMLVideoElement;

/**
The empty copy of `source`: a canvas becomes the image of its pixels, a frame or video a blank box.
*/
const shell = (source: Element, view: View): Element => {
  const { document } = view;
  if (source instanceof view.HTMLCanvasElement) {
    const image = document.createElement('img');
    try {
      image.src = source.toDataURL();
    } catch {
      // tainted: left blank
    }
    return image;
  }
  const copy = hollow(source, view)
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
const typed = (source: Element, copy: Element, view: View): void => {
  if (source instanceof view.HTMLInputElement) {
    copy.setAttribute('value', source.value);
    copy.toggleAttribute('checked', source.checked);
  } else if (source instanceof view.HTMLTextAreaElement) {
    copy.textContent = source.value;
  } else if (source instanceof view.HTMLOptionElement) {
    copy.toggleAttribute('selected', source.selected);
  }
};

/**
Inline the pictures a copy draws: an image's source and a background image's first URL.
*/
const pictures = (job: Job, source: Element, copy: Element): void => {
  if (source instanceof job.view.HTMLImageElement) {
    copy.removeAttribute('srcset');
    copy.removeAttribute('sizes');
    inline(job, source.currentSrc || source.src, (data) => {
      copy.setAttribute('src', data);
    });
  }
  inline(job, found(backdrop, job.view.getComputedStyle(source).backgroundImage) ?? '', (data) => {
    copy.setAttribute('style', `${copy.getAttribute('style')};background-image:url("${data}")`);
  });
};

const pseudo = (source: Element, which: '::after' | '::before', view: View): Element[] => {
  const computed = view.getComputedStyle(source, which);
  const words = found(quoted, computed.content);
  if (words === undefined) {
    return [];
  }
  const span = view.document.createElement('span');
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
  const shifter = copy.ownerDocument.createElement('div');
  shifter.setAttribute('style', `transform:translate(${-scrollLeft}px,${-scrollTop}px)`);
  shifter.append(...children);
  copy.append(shifter);
};

/**
The clone of one node, as a list: none for what is never drawn, its styles inlined as they computed.
*/
const twin = (node: Node, job: Job): Node[] => {
  const { view } = job;
  if (node instanceof view.Text) {
    return [view.document.createTextNode(node.data)];
  }
  if (!(node instanceof view.Element) || idle.has(node.tagName)) {
    return [];
  }
  const computed = view.getComputedStyle(node);
  const copy = shell(node, view);
  copy.setAttribute('style', styleOf(computed, node) + fixed(node, computed, view));
  for (const family of computed.fontFamily.split(',')) {
    job.families.add(family.replaceAll(/["']/gu, '').trim());
  }
  typed(node, copy, view);
  pictures(job, node, copy);
  if (
    !(
      node instanceof view.HTMLCanvasElement ||
      node instanceof view.HTMLTextAreaElement ||
      hollow(node, view)
    )
  ) {
    scrolled(node, copy, [
      ...pseudo(node, '::before', view),
      ...[...node.childNodes].flatMap((child) => twin(child, job)),
      ...pseudo(node, '::after', view),
    ]);
  }
  return [copy];
};

const fetched = async (href: string, view: View): Promise<CSSRule[]> => {
  const sheet = new view.CSSStyleSheet();
  const response = await fetch(href);
  await sheet.replace(await response.text());
  return [...sheet.cssRules];
};

/**
A sheet's rules; a cross-origin sheet is fetched again to read them.
*/
const rulesOf = async (sheet: CSSStyleSheet, view: View): Promise<CSSRule[]> => {
  try {
    return [...sheet.cssRules];
  } catch {
    const [outcome] = await Promise.allSettled([fetched(sheet.href ?? '', view)]);
    return outcome.status === 'fulfilled' ? outcome.value : [];
  }
};

const unquote = (value: string): string => value.replaceAll(/["']/gu, '').trim();

const facesOf = async (sheet: CSSStyleSheet, view: View): Promise<Face[]> => {
  const rules = await rulesOf(sheet, view);
  return rules.flatMap((rule): Face[] =>
    rule instanceof view.CSSFontFaceRule ? [[rule, sheet.href ?? view.location.href]] : [],
  );
};

const faceCss = async ([{ style }, base]: Face): Promise<string> => {
  const source = style.getPropertyValue('src');
  const url = found(woff2, source) ?? found(anyFont, source) ?? '';
  const { href } = new URL(url, base);
  const data = await toData(href);
  return `@font-face{font-family:${style.getPropertyValue('font-family')};font-weight:${style.getPropertyValue('font-weight') || 'normal'};font-style:${style.getPropertyValue('font-style') || 'normal'};src:url(${data});}`;
};

/**
The web fonts the clone uses, as @font-face rules with their files inline.
*/
const fonts = async ({ families, view }: Job): Promise<string> => {
  const sheets = await Promise.all(
    [...view.document.styleSheets].map(async (sheet) => facesOf(sheet, view)),
  );
  const used = sheets
    .flat()
    .filter(([{ style }]) => families.has(unquote(style.getPropertyValue('font-family'))));
  const settled = await Promise.allSettled(used.map(async (face) => faceCss(face)));
  return settled
    .flatMap((outcome) => (outcome.status === 'fulfilled' ? [outcome.value] : []))
    .join('');
};

const colour = (view: View): string =>
  [view.document.documentElement, view.document.body]
    .map((element) => view.getComputedStyle(element).backgroundColor)
    .find((value) => !transparent.has(value)) ?? '#fff';

/**
The whole page as one sheet at its own size, the clone in it, ready to serialize.
*/
const sheetOf = (tree: Node[], css: string, view: View): string => {
  const { document } = view;
  const page = document.createElement('div');
  const width = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
  const height = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
  const style = document.createElement('style');
  style.textContent = css;
  page.setAttribute(
    'style',
    `position:relative;overflow:hidden;width:${width}px;height:${height}px;background:${colour(view)}`,
  );
  page.append(style, ...tree);
  const serializer = new XMLSerializer();
  return `<foreignObject x="0" y="0" width="${width}" height="${height}">${serializer.serializeToString(page)}</foreignObject>`;
};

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
A PNG data URL of the viewport `rect` as the page in `view` looks now, live form state and all: the DOM is cloned with its computed styles inlined, drawn through an SVG foreignObject onto a canvas, and cropped. The clone is taken before the first await, so the page is caught at the call; cross-origin images without CORS, frames, video and shadow DOM come out blank.
*/
const paint = async (
  rect: Rect,
  scale = devicePixelRatio,
  view: View = globalThis,
): Promise<string> => {
  const job: Job = { families: new Set(), tasks: [], view };
  const tree = twin(view.document.body, job);
  const css = await fonts(job);
  await Promise.all(job.tasks);
  const [width, height] = [Math.round(rect.width), Math.round(rect.height)];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width * scale}" height="${height * scale}" viewBox="${rect.left + view.scrollX} ${rect.top + view.scrollY} ${width} ${height}">${sheetOf(tree, css, view)}</svg>`;
  const image = await decode(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  const canvas = Object.assign(document.createElement('canvas'), {
    height: Math.round(height * scale),
    width: Math.round(width * scale),
  });
  canvas.getContext('2d')?.drawImage(image, 0, 0);
  return canvas.toDataURL('image/png');
};

export { type Rect, type View, paint };
