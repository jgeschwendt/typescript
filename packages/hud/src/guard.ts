// What crosses each of the server's ways in, checked before any of it is taken: a body or a frame that is not JSON,
// not an object, or lacks a field its action uses (or carries one of another type) is malformed, and stores nothing.
import type { Pin } from './moves.js';
import type { AgentRequest, Answer, Detail, Name } from './protocol.js';

type Check = (value: unknown) => boolean;
type Fields = Record<string, unknown>;
// a write of `<hud-link-next>`, the body of its `POST`: the action and the thread's id, with `context`, `text` and
// maybe a point or a box (`left`, `top`, `width`, `height`), a box's `image` and the page's `inspect` for an `open`,
// `context`, `left`, `top` and maybe `inspect` for an `anchor`, `message` and `text` for an `edit` or a `reply`
type Write = Pick<Pin, 'context' | 'height' | 'inspect' | 'left' | 'top' | 'width'> & {
  action: Name;
  id: string;
  // a PNG data URL
  image?: string;
  message?: string;
  page: string;
  text?: string;
};

const json: (text: string) => unknown = JSON.parse;

/**
A body or a frame as JSON, undefined for one that is not.
*/
const parsed = (text: string): unknown => {
  try {
    return json(text);
  } catch {
    return undefined;
  }
};

const isRecord = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const finite: Check = (value) => typeof value === 'number' && Number.isFinite(value);
const words: Check = (value) => typeof value === 'string';
const maybe =
  (check: Check): Check =>
  (value) =>
    value === undefined || check(value);
// an object whose every field of `shape` passes its check; a field `shape` does not name is not looked at
const has =
  (shape: Record<string, Check>): Check =>
  (value) =>
    isRecord(value) && Object.entries(shape).every(([key, check]) => check(value[key]));

// an element's context, whole: what `wire` and a watch line spell
const context = has({ heading: maybe(words), label: words, selector: words, tag: words });
const point = { left: maybe(finite), top: maybe(finite) };
// a point, or with a size the box it starts
const box = { ...point, height: maybe(finite), width: maybe(finite) };

// a screenshot as a page sends it: a PNG data URL, its base64 in the group `base64`
const pngData = /^data:image\/png;base64,(?<base64>[\w+/=]+)$/u;
const png: Check = (value) => typeof value === 'string' && pngData.test(value);
const inspect = maybe(isRecord);

const write = { action: words, id: words, page: words };
const worded = has({ ...write, message: words, text: words });
const writes = new Map<string, Check>([
  ['anchor', has({ ...write, ...point, context, inspect })],
  ['edit', worded],
  ['open', has({ ...write, ...box, context, image: maybe(png), inspect, text: words })],
  ['reply', worded],
]);

/**
Whether a door body is a write: its `action`, `id` and `page` strings, and what its action uses: an `open`'s `context` and `text`, its point or box (`left`, `top`, `width`, `height`: finite numbers, or none), its `image` (a PNG data URL, or none) and its `inspect` (an object, or none), an `anchor`'s `context`, its point (finite numbers, or none: the element itself) and its `inspect`, an `edit`'s or a `reply`'s `message` and `text`.
*/
const isWrite = (value: unknown): value is Write =>
  isRecord(value) && (writes.get(String(value['action'])) ?? has(write))(value);

const named = { id: words };
const pin = {
  context: maybe(words),
  height: maybe(finite),
  inspect,
  selector: words,
  width: maybe(finite),
  x: finite,
  y: finite,
};
const frames = new Map<string, Check>([
  ['anchor', has({ ...named, ...pin })],
  ['delete', has(named)],
  ['edit', has({ ...named, index: maybe(finite), text: words })],
  ['hello', has({ page: words })],
  ['inspect', has({ request: words })],
  ['open', has({ ...pin, page: words, shot: maybe(words), text: words })],
  ['read', has(named)],
  ['reopen', has(named)],
  ['reply', has({ ...named, text: words })],
  ['resolve', has(named)],
]);

/**
Whether an old socket's frame is one of the protocol's: a known `name` and the fields that move uses, each of its type.
*/
const isFrame = (value: unknown): value is Answer | Detail =>
  isRecord(value) && (frames.get(String(value['name']))?.(value) ?? false);

const asked = { ...point, id: words, text: maybe(words) };
const asks = new Map<string, Check>([['move', has({ ...asked, context })]]);

/**
Whether an agent's body is its `move`'s: an `id` string, `text` a string when sent, and for a `move` the whole `context` and its point.
*/
const isAgentRequest = (value: unknown, move: string): value is AgentRequest =>
  (asks.get(move) ?? has({ ...asked, context: maybe(context) }))(value);

export { type Write, isAgentRequest, isFrame, isWrite, parsed, pngData };
