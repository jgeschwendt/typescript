import type { Context } from './context.js';

/**
A point on an element's box, `left` and `top` each a percent of it; or a place in the viewport, in CSS pixels.
*/
type Point = { left: number; top: number };

const whole = 100;
const hundredths = 100;

const share = (offset: number, size: number): number =>
  Math.round(Math.min(1, Math.max(0, offset / (size || 1))) * whole * hundredths) / hundredths;

/**
The point of the viewport place `at` on `element`'s box, each side a percent of it (0–100), clamped to the box.
*/
const pointOf = (element: Element, at: Point): Point => {
  const { height, left, top, width } = element.getBoundingClientRect();
  return { left: share(at.left - left, width), top: share(at.top - top, height) };
};

/**
The viewport place of `point` on `element`'s box.
*/
const placeOf = (element: Element, point: Point): Point => {
  const { height, left, top, width } = element.getBoundingClientRect();
  return {
    left: left + (width * point.left) / whole,
    top: top + (height * point.top) / whole,
  };
};

/**
Whether `node` or a box above it clips the viewport place `at` away: a frame scrolled past the anchor.
*/
const isClipped = (node: Element | null, at: Point): boolean => {
  if (!node) {
    return false;
  }
  const { bottom, left, right, top } = node.getBoundingClientRect();
  const { overflowX, overflowY } = getComputedStyle(node);
  return (
    (!/^(?:visible)*$/u.test(overflowX + overflowY) &&
      (at.left < left || at.left > right || at.top < top || at.top > bottom)) ||
    isClipped(node.parentElement, at)
  );
};

/**
The element `selector` names in the page, or undefined, for an invalid selector too.
*/
const resolve = (selector: string): Element | undefined => {
  const find = (): Element | undefined => document.querySelector(selector) ?? undefined;
  try {
    return find();
  } catch {
    return undefined;
  }
};

/**
Whether `element` renders: connected, displayed up the tree, not visibility-hidden.
*/
const isVisible = (element: Element): boolean =>
  element.checkVisibility({ visibilityProperty: true });

const headings = 'h1, h2, h3, h4, h5, h6';
const visuals = 'canvas, figure, img, picture, svg, table, video';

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
The live element a lost thread belongs on, read from its context: first an element of its `tag` whose alt, aria-label or text starts with its `label`; else the first visible figure or visual block under its `heading`'s section, the section's first element, or the heading itself; undefined when neither is found.
*/
const nearest = ({
  heading: title,
  label,
  tag,
}: Readonly<Omit<Context, 'selector'>>): Element | undefined => {
  const all = [...document.querySelectorAll('*')];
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
      (section.find((element) => element.matches(visuals) && isVisible(element)) ??
        section[0] ??
        heading))
  );
};

export { type Point, isClipped, isVisible, nearest, placeOf, pointOf, resolve };
