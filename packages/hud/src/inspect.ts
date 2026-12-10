import { placeOf } from './anchor.js';
import type { Inspect, Point, Rect } from './link.js';

/**
`hud:context`'s detail: the viewport `point` the comment is aimed at, in CSS pixels, the box's `rect` for a box, and `attach`, which a listener calls synchronously with what it knows; several attaches shallow-merge.
*/
type Asking = { attach: (state: Inspect) => void; point: Point; rect?: Rect };

/**
Ask the page what it knows of `element` at `point` on its box, each side a percent of it: a `hud:context` on the element, bubbling and composed, carrying the point's place in the viewport, whose listeners `attach` state, merged; undefined when none does.
*/
const inspectOf = (element: Element, point: Point, rect?: Rect): Inspect | undefined => {
  const state: Inspect = {};
  const attach = (next: Inspect): void => {
    Object.assign(state, next);
  };
  element.dispatchEvent(
    new CustomEvent<Asking>('hud:context', {
      bubbles: true,
      composed: true,
      detail: { attach, point: placeOf(element, point), ...(rect && { rect }) },
    }),
  );
  return Object.keys(state).length > 0 ? state : undefined;
};

declare global {
  interface GlobalEventHandlersEventMap {
    // dispatched on the element a comment is aimed at or re-pinned to, for the page to attach what it knows
    'hud:context': CustomEvent<Asking>;
  }
}

export { type Asking, inspectOf };
