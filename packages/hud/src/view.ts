// The page, one notion of it: the document and window hud works on and the frame that shows them, none unframed.
// Every component reads the page from the element's `view`, never the global `document` or `window`, so a page in a
// frame is pinned, picked, painted and followed as the element's own document is.
import type { Point } from './anchor.js';

/**
The page hud works on: its `document` and `window`, the `frame` that shows it inside the element's own document (none when the page is that document), and the `signal` everything attached to it lives on, aborted when the frame loads the next page or the element leaves the document.
*/
type View = Readonly<{
  document: Document;
  frame: HTMLIFrameElement | undefined;
  signal: AbortSignal;
  window: typeof globalThis;
}>;

/**
Where the page's viewport sits in the element's own, in CSS pixels: the frame's content box, the origin unframed.
*/
const offsetOf = ({ frame }: Pick<View, 'frame'>): Point => {
  if (!frame) {
    return { left: 0, top: 0 };
  }
  const { left, top } = frame.getBoundingClientRect();
  return { left: left + frame.clientLeft, top: top + frame.clientTop };
};

/**
The document an event's target is in, or is.
*/
const documentOf = ({ target }: Event): unknown =>
  target && (Reflect.get(target, 'ownerDocument') ?? target);

/**
The viewport place of a pointer `event` in the page: as the event says when its target is in the page, less the frame's offset when it is in the element's own document.
*/
const placeIn = (view: View, event: MouseEvent): Point => {
  const isPage = documentOf(event) === view.document;
  const { left, top } = isPage ? { left: 0, top: 0 } : offsetOf(view);
  return { left: event.clientX - left, top: event.clientY - top };
};

/**
The documents a component hears for the page: the page's, and the element's own when it is another (keys pressed while the rail has the focus, a pointer that left the frame).
*/
const documentsOf = ({ document: page }: View): Document[] => [...new Set([page, document])];

/**
The windows a component follows for the page: the page's, whose scroll and resize move what stands on it, and the element's own, whose resize moves the frame.
*/
const windowsOf = ({ window: page }: View): (typeof globalThis)[] => [
  ...new Set([page, globalThis]),
];

/**
Whether `target`, from any window, is an element: a frame's nodes are not instances of this window's classes.
*/
const isElement = (target: unknown): target is Element =>
  typeof target === 'object' &&
  target !== null &&
  Reflect.get(target, 'nodeType') === Node.ELEMENT_NODE;

/**
Lay `box`, a fixed layer of the element's shadow root, over the page: over the frame's box when it is framed, so what is drawn on it is clipped to the frame as it is to the viewport unframed.
*/
const cover = (view: View, box: HTMLElement): void => {
  const { frame } = view;
  if (!frame) {
    return;
  }
  const { left, top } = offsetOf(view);
  Object.assign(box.style, {
    height: `${frame.clientHeight}px`,
    inset: `${top}px auto auto ${left}px`,
    width: `${frame.clientWidth}px`,
  });
};

export { type View, cover, documentsOf, isElement, offsetOf, placeIn, windowsOf };
