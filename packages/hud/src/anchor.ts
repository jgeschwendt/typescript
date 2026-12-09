type Pin = {
  x: number;
  y: number;
};

const percent = 100;
const hundredths = 100;

const share = (offset: number, size: number): number =>
  Math.round(Math.min(1, Math.max(0, offset / (size || 1))) * percent * hundredths) / hundredths;

/**
The `{x, y}` percentages (0–100) of a client point inside `element`'s box, clamped to it.
*/
const pinOf = (element: Element, clientX: number, clientY: number): Pin => {
  const { height, left, top, width } = element.getBoundingClientRect();
  return { x: share(clientX - left, width), y: share(clientY - top, height) };
};

type Box = Pin & { height: number; width: number };
type Span = Pick<DOMRect, 'bottom' | 'left' | 'right' | 'top'>;

const hundredth = (value: number): number => Math.round(value * hundredths) / hundredths;

/**
The `{x, y, width, height}` percentages (0–100) of a client rectangle inside `element`'s box, clamped to it.
*/
const boxOf = (element: Element, { bottom, left, right, top }: Span): Box => {
  const start = pinOf(element, left, top);
  const end = pinOf(element, right, bottom);
  return { ...start, height: hundredth(end.y - start.y), width: hundredth(end.x - start.x) };
};

/**
The smallest element at or above `element` whose box holds the client rectangle `span`.
*/
const holding = (element: Element, span: Span): Element => {
  const { bottom, left, right, top } = element.getBoundingClientRect();
  const { parentElement } = element;
  return parentElement &&
    (left > span.left || top > span.top || right < span.right || bottom < span.bottom)
    ? holding(parentElement, span)
    : element;
};

/**
The document coordinates of a pin on `element`.
*/
const placeOf = (element: Element, { x, y }: Pin): { left: number; top: number } => {
  const { height, left, top, width } = element.getBoundingClientRect();
  return {
    left: left + scrollX + (width * x) / percent,
    top: top + scrollY + (height * y) / percent,
  };
};

/**
The element `selector` names under `root`, or undefined — for an invalid selector too.
*/
const resolve = (selector: string, root: ParentNode = document): Element | undefined => {
  const find = (): Element | undefined => root.querySelector(selector) ?? undefined;
  try {
    return find();
  } catch {
    return undefined;
  }
};

/**
Whether `selector` matches exactly one element under `root`.
*/
const unique = (selector: string, root: ParentNode = document): boolean =>
  root.querySelectorAll(selector).length === 1;

const nthOfType = (element: Element): string => {
  const siblings = [...(element.parentElement?.children ?? [element])].filter(
    (sibling) => sibling.localName === element.localName,
  );
  return `${element.localName}:nth-of-type(${siblings.indexOf(element) + 1})`;
};

const grow = (node: Element | null, path: string, scope: ParentNode): string => {
  if (!node) {
    return path;
  }
  const join = (part: string): string => (path ? `${part} > ${path}` : part);
  const strict = join(nthOfType(node));
  const parts = [...(node.id ? [`#${CSS.escape(node.id)}`] : []), node.localName].map((part) =>
    join(part),
  );
  return (
    [...parts, strict].find((selector) => unique(selector, scope)) ??
    grow(node.parentElement, strict, scope)
  );
};

/**
A short selector unique in `element`'s document: `#id`, else the tag, else tag:nth-of-type, grown up the tree.
*/
const selectorFor = (element: Element): string => grow(element, '', element.ownerDocument);

/**
Whether `element` renders: connected, displayed up the tree, not visibility-hidden.
*/
const visible = (element: Element): boolean =>
  element.checkVisibility({ visibilityProperty: true });

const headings = 'h1, h2, h3, h4, h5, h6';
const visuals = 'canvas, figure, img, picture, svg, table, video';
const spoken = /^(?<tag>\S+) "(?<label>.*?)"(?: · under "(?<title>.*)")?$/u;

/**
An element as a context string says it: its `tag`, its `label` and the `heading` it sits under.
*/
type Spoken = { heading?: string | undefined; label: string; tag: string };

/**
The context string of an element, `<tag> "<label>" · under "<heading>"`. One with no tag is a string `heard` could not read, kept whole as its label, and says that label again.
*/
const spell = ({ heading, label, tag }: Spoken): string =>
  tag === '' ? label : `${tag} "${label}"${heading === undefined ? '' : ` · under "${heading}"`}`;

/**
A context string read back into its parts, `spell`'s inverse: one that is not in its form (none at all included) is kept whole as the label, under no tag.
*/
const heard = (context = ''): Spoken => {
  const { label = context, tag = '', title } = spoken.exec(context)?.groups ?? {};
  return { ...(title !== undefined && { heading: title }), label, tag };
};

const flat = (node: Node): string => (node.textContent ?? '').trim().replaceAll(/\s+/gu, ' ');

const level = (heading: Element): number => Number(heading.localName.slice(1));

/**
The elements after `heading` and before the next heading of its level or higher, document order.
*/
const sectionOf = (heading: Element, all: Element[]): Element[] => {
  const after = all.slice(all.indexOf(heading) + 1).filter((element) => !heading.contains(element));
  const end = after.findIndex(
    (element) => element.matches(headings) && level(element) <= level(heading),
  );
  return end === -1 ? after : after.slice(0, end);
};

/**
The live element a lost thread belongs on, read from its `context` (`<tag> "<label>" · under "<heading>"`): first an element of that tag whose alt, aria-label or text starts with the label; else the first visible figure or visual block under the heading's section, its first element, or the heading itself; undefined when neither is found.
*/
const nearest = (context: string, root: Document = document): Element | undefined => {
  const { heading: title, label, tag } = heard(context);
  const all = [...root.querySelectorAll('*')];
  const named = all.find(
    (element) =>
      label !== '' &&
      element.localName === tag &&
      [element.getAttribute('alt'), element.getAttribute('aria-label'), flat(element)].some(
        (text) => text?.startsWith(label) === true,
      ),
  );
  const heading = all.find((element) => element.matches(headings) && flat(element) === title);
  const section = heading ? sectionOf(heading, all) : [];
  return (
    named ??
    (heading &&
      (section.find((element) => element.matches(visuals) && visible(element)) ??
        section[0] ??
        heading))
  );
};

export {
  type Box,
  type Pin,
  type Span,
  type Spoken,
  boxOf,
  heard,
  holding,
  nearest,
  pinOf,
  placeOf,
  resolve,
  selectorFor,
  spell,
  unique,
  visible,
};
