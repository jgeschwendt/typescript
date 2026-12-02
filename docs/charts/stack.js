// hud's threads over their pins, in three.js: the page is a textured plane in the world, each pin a coin on it casting a soft
// shadow, each thread a card floating flat over its pin. The machine is docs/data/hud-thread.json, the same data the thread
// figure runs. WebGL draws everything, in one depth buffer: the page, coins, halo, stems, boxes and each card's slab and face
// (a texture painted from the card's content). Each card and pin also has an invisible element in a CSS3D layer over it, for
// the keyboard and the screen reader. The threads come from the
// page's hud (`hud:threads`, the page's server's or the browser's own), the page's picture from its hud (`hud:paint`); a click asks hud to show a thread (`hud:show`), hud's
// `hud:select` lights it, and hud's `hud:context` asks for what the canvas shows under the pointer.
import {
  AmbientLight,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  Line,
  LineBasicMaterial,
  LineDashedMaterial,
  LineLoop,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Raycaster,
  SRGBColorSpace,
  Scene,
  ShadowMaterial,
  Shape,
  TextureLoader,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { CSS3DObject, CSS3DRenderer } from 'three/addons/renderers/CSS3DRenderer.js';
import { TURNS, chain, d3, load, machine, mount, refill } from './library.js';

const root = globalThis.document.querySelector('#thread-stack');
const data = await load('hud-thread.json');
const layerData = await load('hud-layer.json');
const board = await load('hud-board.json');
const { byId, enter, takes } = machine(data);
// the tilt is the page's lean back from facing the viewer, in degrees; the camera stands this many page extents away
const PITCH = 33;
const PITCH_MAX = 82;
const PITCH_MIN = 0;
const YAW = 0;
const CAMERA = 1.3;
const ZOOM = 1.25;
const ZOOM_MAX = 2.6;
const ZOOM_MIN = 0.1;
const TUNING = {
  camera: CAMERA,
  pitch: PITCH,
  pitchMax: PITCH_MAX,
  pitchMin: PITCH_MIN,
  yaw: YAW,
  zoom: ZOOM,
  zoomMax: ZOOM_MAX,
  zoomMin: ZOOM_MIN,
};
const PAGE_WIDTH = 720;
const page = { height: 0, path: '', width: PAGE_WIDTH };
const BOARD_WIDTH = 312;
// the board's edges: the connectors a thread comes in and goes out by, left and right, and the inputs' headers, above and below
const LEAD = 18;
const HEADER = 22;
const SHEET_PAD = 12;
const SHEET_WIDTH = BOARD_WIDTH + 2 * (SHEET_PAD + LEAD);
const HEAD = ['thread', 'anchor', 'state', 'whose move'];
const EMPTY = 'no threads yet — press c, then pick an element to add one';
const MOTION = globalThis.matchMedia('(prefers-reduced-motion: reduce)');
const FIGURE = 'threads-on-the-page';

/**
The threads hud last announced, kept from the page's first moments: the figure draws them once it is built (`draw` is set), and on every change after.
*/
const live = { draw: undefined, threads: [] };
globalThis.document.addEventListener('hud:threads', ({ detail }) => {
  live.threads = detail.threads;
  live.draw?.(detail.threads);
});

/**
hud's own snapshot, kept in the tab: the filter it shows and the thread its panel is open on.
*/
const readLayer = () => {
  try {
    return JSON.parse(sessionStorage.getItem('hud:layer'));
  } catch {
    return {};
  }
};
const saved = readLayer() ?? {};
const filter = { resolved: saved.value?.resolved ?? 'hidden' };
const byElement = new Map();
// the page's picture is painted at this many device pixels per page unit
const PAINT_SCALE = 2;
const MIN_SIZE = 2;
// the scale of the document onto the page plane, set once the page has its layout
const world = { scale: 1 };
// the document's size when last surveyed, the timer of the survey waiting on the page to settle, the latest paint's number
const seen = { height: 0, paint: 0, timer: 0, width: 0 };
const SETTLE = 4;
const DEBOUNCE = 250;
// the readout of the view: degrees whole, the zoom to this many places
const ZOOM_PLACES = 2;

/**
An `{x, y}` pair, the wire format's keys spelled as data.
*/
const pair = (across, down) =>
  Object.fromEntries([
    ['x', across],
    ['y', down],
  ]);

/**
`node`'s box on the page plane, in its units, clipped to the plane; none when it lies off the plane or is not drawn.
*/
const planeBox = (node) => {
  const { height, left, top, width } = node.getBoundingClientRect();
  const { scale } = world;
  const across = (left + globalThis.scrollX) * scale;
  const first = Math.max(0, (top + globalThis.scrollY) * scale);
  const last = Math.min(page.height, (top + globalThis.scrollY + height) * scale);
  return (
    width > 0 &&
    last - first >= 1 &&
    across < page.width && {
      height: Math.max(MIN_SIZE, last - first),
      width: Math.max(MIN_SIZE, Math.min(page.width - across, width * scale)),
      ...pair(across, first),
    }
  );
};

/**
The element for `selector` in this page, when it is drawn.
*/
const find = (selector) => {
  try {
    return globalThis.document.querySelector(selector);
  } catch {
    return false;
  }
};

const ensure = (selector) => {
  if (!byElement.has(selector)) {
    const node = find(selector);
    byElement.set(selector, node && planeBox(node));
  }
  return byElement.get(selector);
};

/**
Take the document's layout as `seen` holds it: the whole document onto the plane, the plane the document's shape.
*/
const survey = () => {
  world.scale = page.width / seen.width;
  page.height = Math.round(seen.height * world.scale);
  page.path = globalThis.location.pathname;
  byElement.clear();
};

const DURATION = 500;
const FULL = 100;
const HALF = 0.5;
const KEY_STEP = 8;
const ORBIT_RATE = 0.4;
const SLOP = 4;
const STACK_BASE = 20;
const STACK_STEP = 60;
const WHEEL_RATE = 0.0015;
/*
the layers over the page plane, bottom to top, each a height above it:
base is the plane itself, on which the coins (and the draft's) rest with their halos, cards the threads' cards one above the other with a gap between,
active the lift of the selected thread's card over the highest of the others
*/
const ACTIVE_LIFT = 24;
const CARDS_FLOOR = 50;
const BAND = { active: ACTIVE_LIFT, base: 0, cards: CARDS_FLOOR };
// the boxes lie just over the page plane, so it never hides them
const BOX_RAISE = BAND.base + 1;
// a coin is 4px thick, a card's edge and the page's 6px; a card's slab and its painted face share one rounded outline
const COIN_THICK = 4;
// a coin rests on the page plane with nothing under it: its top is its thickness above the plane, and its stem and pin start there
const PIN_RAISE = BAND.base + COIN_THICK;
const CARD_THICK = 6;
const CARD_RADIUS = 8;
// the segments of each rounded corner, enough to read as a curve at any zoom
const CORNER_SEGMENTS = 16;
// the clear space between one card's slab and the next
const CARD_GAP = 6;
const CARD_STEP = CARD_THICK + CARD_GAP;
const COIN_RADIUS = 12;
// the scene is fitted to its content with this much room round it, and is never taller than half the viewport
const FIT_PAD = 24;
const VIEWPORT_SHARE = 0.5;
const heightMax = () => globalThis.innerHeight * VIEWPORT_SHARE;
const GAP = 6;
// the lane of threads whose anchor is gone: the page's right margin, a card's room apiece
const LANE_GAP = 24;
const GONE = ' · anchor gone';

// ─── a card's head: the thread's name over its anchor; its comments are in hud's panel ───────────
const LINE_CHARS = 44;
const LINE_HEIGHT = 15;
const HEAD_HEIGHT = LINE_HEIGHT + GAP;

// ─── a card's machine: a circuit board, the states pads and every move a trace between them ──────
// docs/data/hud-board.json places it by hand: the pads, the regions, each trace's route, the edge connectors, the input headers
const CHIP_HEIGHT = 18;
// the status pad's spinner: its radius and its inset from the pad's left edge
const SPIN_RADIUS = 4;
const SPIN_INSET = 5;
const SPIN_ROOM = 2 * (SPIN_INSET + 2 * SPIN_RADIUS);
const CHIP_CHAR = 6;
const CHIP_TEXT_PAD = 8;
const BOARD_HEIGHT = 210;
const STATUS = 'open.status';

const FINGER_HEIGHT = 6;
const FINGER_WIDTH = 10;
const CORNER = 4;
const ARROW = 5;
const PIN_CHAR = 5;
const PIN_HEIGHT = 10;
const PIN_PAD = 8;
const PIN_RADIUS = 2;
const shortOf = (event) => event.replace(/^(?:agent|user)\./u, '');
const PLACE_PARTS = 3;
const pointsOf = (text) => text.split(' ').map((corner) => corner.split(',').map(Number));

/**
A label's place, `across,down,align`.
*/
const placeOf = (text) => {
  const [across, down, align] = text.split(',', PLACE_PARTS);
  return { across: Number(across), align, down: Number(down) };
};

/**
A trace's path: straight runs between its corners, each corner rounded.
*/
const runOf = (points) => {
  const path = new globalThis.Path2D();
  const bends = points.slice(1, -1).entries();
  path.moveTo(...points[0]);
  for (const [index, corner] of bends) {
    path.arcTo(...corner, ...points[index + 2], CORNER);
  }
  path.lineTo(...points.at(-1));
  return path;
};

/**
How a trace ends: the angle it arrives at, and where.
*/
const ARROWHEAD = new globalThis.Path2D();
ARROWHEAD.moveTo(0, 0);
ARROWHEAD.lineTo(-ARROW, -ARROW * HALF);
ARROWHEAD.lineTo(-ARROW, ARROW * HALF);
ARROWHEAD.closePath();
const tipOf = (points) => {
  const [[across, down], [fromAcross, fromDown]] = points.toReversed();
  return { across, angle: Math.atan2(down - fromDown, across - fromAcross), down, head: ARROWHEAD };
};

const PAD_LIST = Object.entries(board.pads).map(([id, [across, down, width]]) => ({
  across,
  down,
  height: CHIP_HEIGHT,
  id,
  label: byId.get(id).label,
  line: CHIP_HEIGHT,
  width,
}));
const REGION_LIST = Object.entries(board.regions).map(([id, { box, name }]) => ({
  box,
  id,
  label: placeOf(name),
  text: byId.get(id).label,
}));

/**
One trace from the route placed for its `from>to>by`; a route missing from the board is an error, never a trace left out.
*/
const wireOf = (key, edge) => {
  const route = board.routes[key];
  if (!route) {
    throw new Error(`hud-board.json has no route for ${key}`);
  }
  const points = pointsOf(route.path);
  return {
    by: edge.by,
    edges: [edge],
    isJoin: Boolean(route.join),
    key,
    node: route.node && pointsOf(route.node)[0],
    path: runOf(points),
    points,
    port: Object.hasOwn(board.regions, edge.from),
    tip: tipOf(points),
  };
};

/**
The data's edges as traces: those of one source, target and owner share one, its events side by side.
*/
const WIRES = [];
for (const edge of data.edges) {
  const key = `${edge.from}>${edge.to}>${edge.by}`;
  const wire = WIRES.find((other) => other.key === key);
  if (wire) {
    wire.edges.push(edge);
  } else {
    WIRES.push(wireOf(key, edge));
  }
}

// a thread is created by the owner's first comment, which enters the machine where its `initial` leads
const CREATED = `created>${enter(data.initial)}>owner`;
const createdPoints = pointsOf(board.routes[CREATED].path);
WIRES.push({
  by: 'owner',
  edges: [],
  isJoin: false,
  key: CREATED,
  path: runOf(createdPoints),
  points: createdPoints,
  port: false,
  tip: tipOf(createdPoints),
});

/**
The pins of one actor's events, each its event's short name in a tab on the header, where hud-board.json puts it.
*/
const pinsOf = (by, isTheirs) => {
  const { pins } = board.headers[by];
  const events = [...new Set(data.edges.filter(isTheirs).map(({ event }) => event))];
  return events
    .toSorted((one, other) => one.localeCompare(other))
    .map((event) => {
      const middle = board.pins[event];
      if (middle === undefined) {
        throw new Error(`hud-board.json has no pin for ${event}`);
      }
      const label = shortOf(event);
      const width = label.length * PIN_CHAR + PIN_PAD;
      return {
        by,
        centre: pins + PIN_HEIGHT * HALF,
        event,
        label,
        middle,
        tab: [middle - width * HALF + HALF, pins + HALF, width - 1, PIN_HEIGHT - 1],
      };
    });
};
const PINS = [
  ...pinsOf('agent', (edge) => edge.by === 'agent'),
  ...pinsOf('owner', (edge) => edge.by !== 'agent'),
];

// each header's rail: a line along the board's edge, the whole width of the card, named at its start
const RAIL_REACH = SHEET_PAD + LEAD;
const RAILS = Object.entries(board.headers).map(([by, { name, nameDown, rail }]) => {
  const path = new globalThis.Path2D();
  path.moveTo(-RAIL_REACH, rail);
  path.lineTo(BOARD_WIDTH + RAIL_REACH, rail);
  return { by, name, nameDown, path };
});

/**
The wires of the inputs: each a run of one pin's wire (or of two sharing it) to the traces it drives. A trace an event drives that no feed reaches is an error, never a pin left unwired.
*/
const FEEDS = board.feeds.map((feed) => ({
  ...feed,
  isOwner: !feed.events[0].startsWith('agent.'),
  path: runOf(pointsOf(feed.path)),
  vias: feed.vias ? pointsOf(feed.vias) : [],
}));
for (const wire of WIRES) {
  for (const { event } of wire.edges) {
    const feeders = FEEDS.filter(
      (feed) => feed.events.includes(event) && feed.wires.includes(wire.key),
    );
    if (feeders.length === 0) {
      throw new Error(`hud-board.json has no feed of ${event} to ${wire.key}`);
    }
  }
}

// every card is the same height: padding, the head, the board between its headers
const SHEET_HEIGHT = 2 * SHEET_PAD + HEAD_HEIGHT + HEADER + BOARD_HEIGHT;
const LANE_STEP = SHEET_HEIGHT + 2 * GAP;

// ─── the tab's machine: the layer machine's regions, each a row of chips ─────────────────────────
const layerNode = (id) => layerData.nodes.find((node) => node.id === id);

/**
A region's states, the one entered first leading.
*/
const statesOf = (region) => {
  const { initial } = layerNode(region);
  return [
    initial,
    ...layerData.nodes
      .filter(({ id }) => id.startsWith(`${region}.`) && id !== initial)
      .map(({ id }) => id),
  ];
};

// the first state of each region, until the tab says otherwise
const INITIAL = Object.fromEntries(
  layerData.parallel.map((region) => [region, layerNode(region).initial.slice(region.length + 1)]),
);
const tab = { value: saved.value ?? INITIAL };

const stateOf = (thread) =>
  thread.state === 'open.status' ? `agent · ${thread.activity ?? 'on it'}…` : thread.state;

/**
A text cut to `room` characters, ending in an ellipsis when it was longer.
*/
const clip = (text, room) => (text.length > room ? `${text.slice(0, room - 1)}…` : text);

/**
A card's head rows, on one line: the name, then the anchor's selector in what room is left.
*/
const layout = (thread) => ({
  height: SHEET_HEIGHT,
  rows: [
    { kind: 'name', text: thread.name, top: SHEET_PAD },
    {
      kind: 'anchor',
      text: clip(thread.anchor.selector, LINE_CHARS - thread.name.length),
      top: SHEET_PAD,
    },
  ],
});

const state = {
  // a reload restores the compose box, so hud's snapshot already names the draft; later hud:state events keep it
  draft: saved.value?.pointer === 'composing' ? saved.context?.aim : undefined,
  height: heightMax(),
  left: 0,
  mix: 0,
  // the hand's pan, screen pixels, on top of the fit's offsets
  panX: 0,
  panY: 0,
  pitch: TUNING.pitch,
  selected: saved.context?.selected,
  theme: 0,
  threads: [],
  top: 0,
  touched: false,
  view: 'page',
  width: 0,
  yaw: TUNING.yaw,
  zoom: 1,
};

// ─── the model ───────────────────────────────────────────────────────────────────────────────────
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const blend = (from, to) => from + (to - from) * state.mix;
// an anchor whose element is gone, to its place in the lane
const lanes = new WeakMap();
const hasLane = (anchor) => lanes.has(anchor);
const goneNote = (anchor) => (hasLane(anchor) ? GONE : '');
const isOn = (thread) => thread.id === state.selected;

/**
The element a thread is pinned to, as its selector names it; a thread whose element is gone is pinned to its place in the lane beside the page, never dropped.
*/
const elementOf = (anchor) =>
  ensure(anchor.selector) || {
    height: 0,
    width: 0,
    ...pair(
      page.width + LANE_GAP + SHEET_WIDTH / 2,
      SHEET_HEIGHT + (lanes.get(anchor) ?? 0) * LANE_STEP,
    ),
  };

/**
A box thread's rectangle in page coordinates; a point has none.
*/
const boxOf = (anchor) => {
  const element = elementOf(anchor);
  return {
    across: element.x + (element.width * anchor.x) / FULL,
    down: element.y + (element.height * anchor.y) / FULL,
    height: (element.height * anchor.height) / FULL,
    width: (element.width * anchor.width) / FULL,
  };
};

/**
Where the pin sits: on the point, or at the box's far corner, as hud draws it.
*/
const pinOf = (anchor) => {
  const element = elementOf(anchor);
  return {
    across: element.x + (element.width * (anchor.x + (anchor.width ?? 0))) / FULL,
    down: element.y + (element.height * (anchor.y + (anchor.height ?? 0))) / FULL,
  };
};

const turnOf = (thread) => TURNS.find(([id]) => chain(thread.state).includes(id))[1];
const anchorText = ({ anchor }) =>
  `${anchor.selector} · x ${anchor.x} y ${anchor.y}${
    anchor.width ? ` · width ${anchor.width} height ${anchor.height}` : ''
  }${goneNote(anchor)}`;
const tableRows = () =>
  state.threads.map((thread) => [thread.name, anchorText(thread), thread.state, turnOf(thread)]);
const labelOf = (thread) => (thread.state === 'resolved' ? '✓' : thread.name.slice(1));

// the cards' heights before the last selection, and how far they have settled to their new ones
const rise = { from: new Map(), time: 1 };

// each card's slot in the cards band, for the threads and selection it was packed for
const slots = { count: 0, of: new Map(), selected: undefined, threads: undefined };

const isOverlap = (one, other) =>
  Math.abs(one.across - other.across) < SHEET_WIDTH &&
  Math.abs(one.down - other.down) < SHEET_HEIGHT;

/**
The lowest floor where a card at `pin` overlaps none already there, which it takes (a new floor when every one is taken).
*/
const seat = (floors, pin) => {
  const free = floors.findIndex((floor) => floor.every((placed) => !isOverlap(placed, pin)));
  const slot = free === -1 ? floors.length : free;
  floors[slot] = [...(floors[slot] ?? []), pin];
  return slot;
};

/**
The cards packed greedily in thread order: each takes the lowest slot where it overlaps no card already there, so cards that do not overlap share a slot and the tower is as tall as the deepest overlap. The selected card takes none.
*/
const pack = () => {
  const floors = [];
  slots.of = new Map();
  for (const thread of state.threads) {
    if (!isOn(thread)) {
      slots.of.set(thread, seat(floors, pinOf(thread.anchor)));
    }
  }
  Object.assign(slots, { count: floors.length, selected: state.selected, threads: state.threads });
};

/**
A card's height over the page plane where it belongs: on the page, in its slot of the cards band, the selected one above them all in the active band; in the stack, stepped up with the selected one lifted.
*/
const bandOf = (thread) => {
  if (slots.threads !== state.threads || slots.selected !== state.selected) {
    pack();
  }
  const index = state.threads.indexOf(thread);
  const others = BAND.cards + (slots.of.get(thread) ?? 0) * CARD_STEP;
  const top = BAND.cards + slots.count * CARD_STEP + BAND.active;
  const stacked = (state.threads.length - index) * STACK_STEP + STACK_BASE;
  return blend(isOn(thread) ? top : others, stacked + Number(isOn(thread)) * BAND.active);
};

/**
A card's height now: its band's, reached by easing from where the last selection left it.
*/
const liftOf = (thread) => {
  const goal = bandOf(thread);
  const from = rise.from.get(thread.id) ?? goal;
  return from + (goal - from) * rise.time;
};

/**
A coin's look: an orphan is an outline on the paper, a resolved one a muted disc, an open one the accent.
*/
const kindOf = (thread) => {
  if (hasLane(thread.anchor)) {
    return 'orphan';
  }
  return thread.state === 'resolved' ? 'resolved' : 'open';
};

// ─── the design tokens, read at runtime: colours come from the page, never the code ──────────────
const TOKENS = [
  'accent',
  'accent-fg',
  'accent-soft',
  'bg',
  'border',
  'border-strong',
  'fg',
  'fg-muted',
  'surface',
  'surface-raised',
];
const CHANNEL = 255;
const WHITE = new Color(1, 1, 1);
const tones = new Map();
const swatch = globalThis.document.createElement('span');
swatch.hidden = true;
globalThis.document.body.append(swatch);
const sample = Object.assign(globalThis.document.createElement('canvas'), {
  height: 1,
  width: 1,
}).getContext('2d', { willReadFrequently: true });

/**
A design token as the canvas parses it: its CSS text (for a 2d canvas), its three colour and its alpha.
*/
const read = (name) => {
  swatch.style.color = `var(--ui-${name})`;
  const text = globalThis.getComputedStyle(swatch).color;
  sample.clearRect(0, 0, 1, 1);
  sample.fillStyle = text;
  sample.fillRect(0, 0, 1, 1);
  const [red, green, blue, alpha] = sample.getImageData(0, 0, 1, 1).data;
  const color = new Color();
  color.setRGB(red / CHANNEL, green / CHANNEL, blue / CHANNEL, SRGBColorSpace);
  return { alpha: alpha / CHANNEL, color, css: text };
};
const tone = (name) => tones.get(name);

// ─── the scene: one graph in WebGL, and the keyboard's handles over it in CSS ────────────────────
const COIN_SEGMENTS = 96;
const FACE_PX = 96;
const FACE_MID = FACE_PX / 2;
const FACE_FONT = 44;
const FACE_RING = 5;
const DASH_ON = 10;
const DASH_OFF = 8;
const FACE_DASH = [DASH_ON, DASH_OFF];
const FACE_RAISE = 0.05;
const DOUBLE = 2;
const RIGHT_ANGLE = 90;
const RIM_SHADE = 0.6;
const AMBIENT = 1.8;
const KEY = 1.4;
// the key light stands above and in front of the page, to the left
const KEY_FRONT = -0.55;
const KEY_LEFT = -0.35;
const KEY_FAR = 1500;
const KEY_AT = new Vector3(KEY_LEFT, KEY_FRONT, 1);
KEY_AT.normalize().multiplyScalar(KEY_FAR);
const SHADOW_SIZE = 2048;
const SHADOW_PAD = 200;
const SHADOW_DEPTH = 4000;
const SHADOW_BIAS = -0.0005;
const SHADOW_BLUR = 3;
const SHADOW_OPACITY = 0.22;
const DASH = 5;
const DASH_GAP = 4;
const TINT = 0.08;
const SHADE_RAISE = 0.1;
const RIM_RAISE = 0.2;
const HALO_RAISE = 0.3;
const HALO_STATIC = 6;
const HALO_REACH = 14;
const RIPPLE = 1600;
const NEAR = 0.02;
const FAR = 4;

// the drawing buffer is kept between frames so hud's box shot, which copies the canvas, gets its pixels
const gl = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
const css = new CSS3DRenderer();
const stage = new Scene();
const pivot = new Group();
const space = new Group();
const camera = new PerspectiveCamera();
stage.add(camera, pivot);
pivot.add(space);
gl.shadowMap.enabled = true;
gl.shadowMap.type = PCFShadowMap;
gl.setPixelRatio(globalThis.devicePixelRatio);
gl.domElement.classList.add('stack-gl');
css.domElement.classList.add('stack-css');

const key = new DirectionalLight(undefined, KEY);
key.castShadow = true;
key.shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE);
Object.assign(key.shadow, { bias: SHADOW_BIAS, normalBias: 1, radius: SHADOW_BLUR });
Object.assign(key.shadow.camera, { far: SHADOW_DEPTH, near: 1 });
space.add(key, key.target, new AmbientLight(undefined, AMBIENT));

const unit = new PlaneGeometry(1, 1);
const disc = new CircleGeometry(1, COIN_SEGMENTS);
const slabGeometry = new BoxGeometry(1, 1, 1);

/**
A rounded rectangle about the origin, its corners arcs of `CORNER_SEGMENTS` steps.
*/
const roundedShape = (width, height, radius) => {
  const across = width * HALF - radius;
  const down = height * HALF - radius;
  const shape = new Shape();
  shape.moveTo(across, -(down + radius));
  for (const [west, north, turn] of [
    [1, -1, -1],
    [1, 1, 0],
    [-1, 1, 1],
    [-1, -1, 2],
  ]) {
    const start = (turn * Math.PI) / DOUBLE;
    shape.absarc(west * across, north * down, radius, start, start + Math.PI / DOUBLE, false);
  }
  return shape;
};

// a card's slab: the rounded outline of its face, CARD_THICK deep, centred on its middle
const cardGeometry = new ExtrudeGeometry(roundedShape(SHEET_WIDTH, SHEET_HEIGHT, CARD_RADIUS), {
  bevelEnabled: false,
  curveSegments: CORNER_SEGMENTS,
  depth: CARD_THICK,
});
cardGeometry.translate(0, 0, -CARD_THICK * HALF);
const coinGeometry = new CylinderGeometry(COIN_RADIUS, COIN_RADIUS, COIN_THICK, COIN_SEGMENTS);
coinGeometry.rotateX(MathUtils.degToRad(RIGHT_ANGLE));
const dashed = (extra) => new LineDashedMaterial({ dashSize: DASH, gapSize: DASH_GAP, ...extra });
const faint = { transparent: true };
const mats = {
  boxLine: dashed(),
  boxSel: dashed(),
  haloRipple: new MeshBasicMaterial({ depthWrite: false, ...faint }),
  haloSoft: new MeshBasicMaterial({ depthWrite: false, ...faint }),
  rim: dashed(),
  shade: new ShadowMaterial({ depthWrite: false, opacity: SHADOW_OPACITY }),
  sheet: new MeshBasicMaterial(),
  slab: new MeshLambertMaterial(),
  stemLine: new LineBasicMaterial(faint),
  stemOrphan: dashed(faint),
  stemSel: new LineBasicMaterial(faint),
  tint: new MeshBasicMaterial({ depthWrite: false, opacity: TINT, ...faint }),
};
const STEMS = ['stemLine', 'stemOrphan', 'stemSel'];
const SKIN = [
  ['boxLine', 'border-strong'],
  ['boxSel', 'accent'],
  ['haloRipple', 'accent'],
  ['haloSoft', 'accent-soft'],
  ['rim', 'border-strong'],
  ['slab', 'border-strong'],
  ['stemLine', 'border-strong'],
  ['stemOrphan', 'border-strong'],
  ['stemSel', 'accent'],
  ['tint', 'accent'],
];

// the page: its picture (or the bare paper), a shadow-receiving skin over it, a dashed rim
const sheet = new Mesh(unit, mats.sheet);
const shade = new Mesh(unit, mats.shade);
const rim = new LineLoop(new BufferGeometry(), mats.rim);
shade.receiveShadow = true;
shade.position.set(0, 0, SHADE_RAISE);
rim.position.set(0, 0, RIM_RAISE);
rim.frustumCulled = false;
const halo = new Group();
const ripple = new Mesh(disc, mats.haloRipple);
const soft = new Mesh(disc, mats.haloSoft);
soft.scale.setScalar(COIN_RADIUS + HALO_STATIC);
halo.add(soft, ripple);
halo.visible = false;
// the page's edge: a slab as thick as a card's, just under the picture, so its side reads from a low angle
const base = new Mesh(slabGeometry, mats.slab);
base.position.set(0, 0, -(CARD_THICK * HALF + FACE_RAISE));
space.add(sheet, shade, rim, halo, base);

/**
The tokens read again, every material and every coin recoloured: the theme moved.
*/
const skin = () => {
  for (const name of TOKENS) {
    tones.set(name, read(name));
  }
  for (const [material, name] of SKIN) {
    mats[material].color.copy(tone(name).color);
  }
  mats.haloSoft.opacity = tone('accent-soft').alpha;
  mats.sheet.color.copy(mats.sheet.map ? WHITE : tone('bg').color);
  state.theme += 1;
};
skin();

// ─── the cards, coins, stems and boxes: one entry a thread ───────────────────────────────────────
const entries = new Map();
const owners = new WeakMap();

const rectangle = (across, down) =>
  [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([west, north]) => new Vector3((west * across) / DOUBLE, (north * down) / DOUBLE, 0));

const outlineOf = (across, down) => {
  const geometry = new BufferGeometry();
  geometry.setFromPoints(rectangle(across, down));
  return geometry;
};
const loader = new TextureLoader();

/**
A page plane's coordinates (px from its top-left, up off it) as the space's: centred, y up.
*/
const spot = (across, down, up) => [across - page.width * HALF, page.height * HALF - down, up];

/**
A card's handle for the keyboard and the screen reader: an empty, invisible box over its face, which WebGL draws.
*/
const makeCard = () => {
  const node = d3
    .create('div')
    .attr('class', 'stack-card')
    .attr('role', 'button')
    .attr('tabindex', 0)
    .style('height', `${SHEET_HEIGHT}px`)
    .style('width', `${SHEET_WIDTH}px`);
  return new CSS3DObject(node.node());
};

// a card's face is painted at this many texels to the px, so its text stays crisp as the view zooms in
const TEXEL = 3;

/**
A card's face: a plane over its slab, textured from a canvas the card's content is painted on, so the face shares the slabs', coins' and stems' depth buffer.
*/
const makeFace = () => {
  const canvas = Object.assign(globalThis.document.createElement('canvas'), {
    height: SHEET_HEIGHT * TEXEL,
    width: SHEET_WIDTH * TEXEL,
  });
  const map = Object.assign(new CanvasTexture(canvas), {
    anisotropy: gl.capabilities.getMaxAnisotropy(),
    colorSpace: SRGBColorSpace,
  });
  const material = new MeshBasicMaterial({
    map,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    toneMapped: false,
    transparent: true,
  });
  const mesh = new Mesh(unit, material);
  mesh.scale.set(SHEET_WIDTH, SHEET_HEIGHT, 1);
  return { canvas, look: '', map, mesh };
};

/**
A pin's button: invisible, for the keyboard and the screen reader, over the coin it names.
*/
const makePin = () =>
  new CSS3DObject(d3.create('button').attr('class', 'stack-pin').attr('type', 'button').node());

const makeCoin = () => {
  const canvas = Object.assign(globalThis.document.createElement('canvas'), {
    height: FACE_PX,
    width: FACE_PX,
  });
  const map = Object.assign(new CanvasTexture(canvas), { colorSpace: SRGBColorSpace });
  const body = new Mesh(coinGeometry, new MeshLambertMaterial());
  const face = new Mesh(disc, new MeshLambertMaterial({ map }));
  body.castShadow = true;
  face.scale.setScalar(COIN_RADIUS);
  face.position.set(0, 0, COIN_THICK * HALF + FACE_RAISE);
  const group = new Group();
  group.add(body, face);
  return { body, canvas, face, group, map };
};

const makeStem = () => {
  const stem = new Line(new BufferGeometry(), mats.stemLine);
  stem.frustumCulled = false;
  return stem;
};

const makeBox = () => {
  const edge = new LineLoop(new BufferGeometry(), mats.boxLine);
  const tint = new Mesh(unit, mats.tint);
  const group = new Group();
  tint.name = 'tint';
  Object.assign(edge, { frustumCulled: false, name: 'edge' });
  group.add(tint, edge);
  return group;
};

const makeSlab = () => {
  const slab = new Mesh(cardGeometry, mats.slab);
  slab.castShadow = true;
  return slab;
};

const spawn = () => {
  const entry = {
    box: makeBox(),
    card: makeCard(),
    coin: makeCoin(),
    face: makeFace(),
    look: '',
    pin: makePin(),
    slab: makeSlab(),
    stem: makeStem(),
    thread: undefined,
  };
  space.add(
    entry.box,
    entry.card,
    entry.coin.group,
    entry.face.mesh,
    entry.pin,
    entry.slab,
    entry.stem,
  );
  return entry;
};

const retire = ({ box, card, coin, face, pin, slab, stem }) => {
  space.remove(box, card, coin.group, face.mesh, pin, slab, stem);
  box.getObjectByName('edge').geometry.dispose();
  stem.geometry.dispose();
  face.map.dispose();
  face.mesh.material.dispose();
  coin.map.dispose();
  coin.body.material.dispose();
  coin.face.material.dispose();
};

// ─── drawing ─────────────────────────────────────────────────────────────────────────────────────
/**
Whether the thread's state is in the part: a pad is its state, a region any state inside it.
*/
const isLit = (thread, part) => chain(thread.state).includes(part.id);

/**
Whether the part is the status chip while the thread is in that state, spinner and all.
*/
const isBusy = (thread, part) => part.id === STATUS && thread.state === STATUS;

/**
A part's words: its label, the status chip's the first word of the agent's activity while it is the state, cut to fit.
*/
const partText = (thread, part) => {
  if (!isBusy(thread, part)) {
    return part.label;
  }
  const room = Math.floor((part.width - CHIP_TEXT_PAD - SPIN_ROOM) / CHIP_CHAR);
  const [word] = (thread.activity ?? 'on it').trim().split(/\s+/u, 1);
  return word.length > room ? `${word.slice(0, room - 1)}…` : word;
};

// ─── a card's face, painted on its canvas: the card's px scaled up by TEXEL ──────────────────────
const CHIP_RADIUS = 4;
const HAIRLINE = 1;
const ORPHAN_ALPHA = 0.7;
const ORPHAN_DASH_LENGTH = 6;
const ORPHAN_DASH = [ORPHAN_DASH_LENGTH, ORPHAN_DASH_LENGTH / DOUBLE];
const RING = 2;
const SPIN_SWEEP = 1.5;

/**
A rounded box at the part's place, filled when asked and stroked.
*/
const roundBox = (context, [across, down, width, height], paint) => {
  context.beginPath();
  context.roundRect(across, down, width, height, paint.radius);
  if (paint.fill) {
    context.fillStyle = paint.fill;
    context.fill();
  }
  context.lineWidth = paint.line ?? HAIRLINE;
  context.setLineDash(paint.dash ?? []);
  context.strokeStyle = paint.stroke;
  context.stroke();
};

/**
Words at a point, the middle of their line.
*/
const words = (context, [text, across, down], style) => {
  Object.assign(context, { fillStyle: style.color, font: style.font, textAlign: style.align });
  context.fillText(text, across, down);
};

/**
The status chip's spinner, a ring with a gap, at the chip's left edge.
*/
const spinner = (context, part, color) => {
  context.beginPath();
  context.arc(
    part.across + SPIN_INSET + SPIN_RADIUS,
    part.down + part.height * HALF,
    SPIN_RADIUS,
    0,
    SPIN_SWEEP * Math.PI,
  );
  Object.assign(context, { lineWidth: RING, strokeStyle: color });
  context.setLineDash([]);
  context.stroke();
};

/**
A region's outline and name of the board, lit when the thread is in it.
*/
const paintRegion = ({ context, fonts, thread }, region) => {
  const isActive = isLit(thread, region);
  const [across, down, width, height] = region.box;
  roundBox(context, [across + HALF, down + HALF, width - 1, height - 1], {
    radius: CHIP_RADIUS,
    stroke: tone(isActive ? 'border-strong' : 'border').css,
  });
  words(context, [region.text, region.label.across, region.label.down], {
    align: region.label.align,
    color: tone(isActive ? 'fg' : 'fg-muted').css,
    font: fonts.tiny,
  });
};

/**
Whether the trace is a move the thread can make now: an edge the machine takes from its state, the deepest state's winning.
*/
const isNext = (thread, wire) =>
  wire.edges.some((edge) => takes(thread.state).get(edge.event) === edge);

const WIRE = 1.25;
const WIRE_LIT = 2;
const VIA = 1.8;
const OWNER_DASH_LENGTH = 3;
const OWNER_DASH = [OWNER_DASH_LENGTH, OWNER_DASH_LENGTH - HALF];
const HOLLOW = 3;

/**
A path stroked: its width, colour and dash.
*/
const strokeOf = (context, path, { color, dash, width }) => {
  Object.assign(context, { lineWidth: width, strokeStyle: color });
  context.setLineDash(dash);
  context.stroke(path);
};

/**
A solid dot, the port and the junction of a trace.
*/
const via = (context, [across, down], color) => {
  context.beginPath();
  context.arc(across, down, VIA, 0, DOUBLE * Math.PI);
  context.fillStyle = color;
  context.fill();
};

/**
A trace's end: the agent's move a solid arrowhead, the owner's a hollow one.
*/
const arrowhead = (context, wire, { color, ground }) => {
  const { across, angle, down } = wire.tip;
  context.save();
  context.translate(across, down);
  context.rotate(angle);
  Object.assign(context, {
    fillStyle: wire.by === 'agent' ? color : ground,
    lineWidth: HAIRLINE,
    strokeStyle: color,
  });
  context.setLineDash([]);
  context.fill(wire.tip.head);
  context.stroke(wire.tip.head);
  context.restore();
};

/**
A trace's colours and width: the accent and heavier while it is a move the thread can make.
*/
const inkOf = (thread, isActive) => ({
  color: tone(isActive ? 'accent' : 'fg-muted').css,
  dash: [],
  ground: tone(isOn(thread) ? 'surface-raised' : 'surface').css,
  width: isActive ? WIRE_LIT : WIRE,
});

/**
One trace: the agent's move solid, the owner's dashed, either's a hollow double rail.
*/
const paintRail = (context, wire, ink) => {
  const isEither = wire.by === 'either';
  const dash = wire.by === 'owner' ? OWNER_DASH : ink.dash;
  strokeOf(context, wire.path, { ...ink, dash, width: ink.width + (isEither ? HOLLOW : 0) });
  if (isEither) {
    strokeOf(context, wire.path, { ...ink, color: ink.ground });
  }
};

/**
A trace's ends: a port where it leaves a region's border, then a dot where it joins another trace or an arrowhead where it enters its target.
*/
const paintEnds = (context, wire, ink) => {
  if (wire.port) {
    via(context, wire.points[0], ink.color);
  }
  if (wire.isJoin) {
    via(context, wire.points.at(-1), ink.color);
    return;
  }
  arrowhead(context, wire, ink);
};

/**
A trace painted whole.
*/
const paintWire = ({ context, thread }, wire) => {
  const ink = inkOf(thread, isNext(thread, wire));
  paintRail(context, wire, ink);
  paintEnds(context, wire, ink);
};

const NODE = 2.6;
const WIRE_OF = new Map(WIRES.map((wire) => [wire.key, wire]));
const NODED = WIRES.filter((wire) => wire.node);

/**
Whether the event is one the thread can take along the trace: an edge of it the machine takes now.
*/
const isFed = (thread, wire, event) =>
  wire.edges.some((edge) => edge.event === event && takes(thread.state).get(event) === edge);

/**
Whether the run of an input's wire reaches a trace it drives now, so it carries the thread's next move.
*/
const isFeedLit = (thread, feed) =>
  feed.events.some((event) =>
    feed.wires.some((wireKey) => isFed(thread, WIRE_OF.get(wireKey), event)),
  );

/**
A run of an input's wire, the agent's solid and the owner's dashed, lit while it reaches a move the thread can make; a via where it forks.
*/
const paintFeed = ({ context, thread }, feed) => {
  const ink = inkOf(thread, isFeedLit(thread, feed));
  strokeOf(context, feed.path, { ...ink, dash: feed.isOwner ? OWNER_DASH : ink.dash });
  for (const at of feed.vias) {
    via(context, at, ink.color);
  }
};

/**
The junction on a trace where its input wires end: a ring, lit with the trace.
*/
const paintNode = ({ context, thread }, wire) => {
  const ink = inkOf(thread, isNext(thread, wire));
  context.beginPath();
  context.arc(...wire.node, NODE, 0, DOUBLE * Math.PI);
  context.fillStyle = ink.ground;
  context.fill();
  Object.assign(context, { lineWidth: WIRE, strokeStyle: ink.color });
  context.setLineDash([]);
  context.stroke();
};

/**
A name written up the edge, centred on its point.
*/
const sideways = (context, [text, across, down], style) => {
  context.save();
  context.translate(across, down);
  context.rotate(-Math.PI * HALF);
  words(context, [text, 0, 0], style);
  context.restore();
};

/**
One edge connector of the board: a dashed block of fingers, the thread's way in or out, and its name along it.
*/
const paintConnector = ({ context, fonts }, connector) => {
  const [across, down, width, height] = connector.box;
  roundBox(context, [across + HALF, down + HALF, width - 1, height - 1], {
    dash: OWNER_DASH,
    radius: CHIP_RADIUS,
    stroke: tone('border-strong').css,
  });
  context.fillStyle = tone('fg-muted').css;
  for (const top of connector.fingers) {
    context.fillRect(connector.left, top - FINGER_HEIGHT * HALF, FINGER_WIDTH, FINGER_HEIGHT);
  }
  sideways(context, [connector.name, ...connector.nameAt], {
    align: 'center',
    color: tone('fg-muted').css,
    font: fonts.tiny,
  });
};

/**
One input pin: its tab on the header, the agent's solid and the owner's dashed, lit while the thread can take its event.
*/
const paintPin = ({ context, fonts, thread }, pin) => {
  const isActive = takes(thread.state).has(pin.event);
  roundBox(context, pin.tab, {
    dash: pin.by === 'owner' ? OWNER_DASH : [],
    fill: tone(isActive ? 'accent' : 'surface').css,
    radius: PIN_RADIUS,
    stroke: tone(isActive ? 'accent' : 'fg-muted').css,
  });
  words(context, [pin.label, pin.middle, pin.centre], {
    align: 'center',
    color: tone(isActive ? 'accent-fg' : 'fg-muted').css,
    font: fonts.tiny,
  });
};

/**
A header's rail along the board's edge, the card's whole width, named at its start.
*/
const paintHeader = ({ context, fonts }, header) => {
  strokeOf(context, header.path, {
    color: tone('border-strong').css,
    dash: header.by === 'owner' ? OWNER_DASH : [],
    width: HAIRLINE,
  });
  words(context, [header.name, 0, header.nameDown], {
    align: 'left',
    color: tone('fg-muted').css,
    font: fonts.tiny,
  });
};

/**
A pad's fill and label, the accent when the thread is in it; the status pad's words leave room for its spinner while it is busy.
*/
const paintChip = ({ context, fonts, thread }, part) => {
  const isActive = isLit(thread, part);
  const isWorking = isBusy(thread, part);
  const rect = [part.across + HALF, part.down + HALF, part.width - 1, part.height - 1];
  roundBox(context, rect, {
    fill: tone(isActive ? 'accent' : 'surface').css,
    radius: CHIP_RADIUS,
    stroke: tone(isActive ? 'accent' : 'border').css,
  });
  const middle = part.across + (part.width + (isWorking ? SPIN_ROOM : 0)) * HALF;
  words(context, [partText(thread, part), middle, part.down + part.line * HALF], {
    align: 'center',
    color: tone(isActive ? 'accent-fg' : 'fg-muted').css,
    font: isActive ? fonts.bold : fonts.small,
  });
  if (isWorking) {
    spinner(context, part, tone('accent-fg').css);
  }
};

/**
The card's box: the accent ring when selected, dashed and faint when its anchor is gone.
*/
const paintFrame = ({ context, thread }) => {
  const isSelected = isOn(thread);
  const isOrphan = hasLane(thread.anchor);
  const line = isSelected ? RING : HAIRLINE;
  const edge = isOrphan ? 'border-strong' : 'border';
  context.globalAlpha = isOrphan ? ORPHAN_ALPHA : 1;
  roundBox(context, [line * HALF, line * HALF, SHEET_WIDTH - line, SHEET_HEIGHT - line], {
    dash: isOrphan ? ORPHAN_DASH : [],
    fill: tone(isSelected ? 'surface-raised' : 'surface').css,
    line,
    radius: CARD_RADIUS,
    stroke: tone(isSelected ? 'accent' : edge).css,
  });
};

/**
The head's one line: the name, then the anchor's selector after it.
*/
const paintHead = ({ context, fonts, thread }) => {
  let across = SHEET_PAD;
  for (const row of thread.rows) {
    const isName = row.kind === 'name';
    words(context, [row.text, across, row.top + LINE_HEIGHT * HALF], {
      align: 'left',
      color: tone(isName ? 'fg' : 'fg-muted').css,
      font: isName ? fonts.name : fonts.mono,
    });
    across += context.measureText(row.text).width + GAP;
  }
};

/**
The board: the rails, the connectors and regions, the inputs' wires and the traces (the thread's next moves over the rest), the junctions, the pins and the pads over them.
*/
const paintBoard = (pen) => {
  const next = WIRES.filter((wire) => isNext(pen.thread, wire));
  const fed = FEEDS.filter((feed) => isFeedLit(pen.thread, feed));
  const layers = [
    [paintHeader, RAILS],
    [paintConnector, board.connectors],
    [paintRegion, REGION_LIST],
    [paintFeed, FEEDS.filter((feed) => !fed.includes(feed))],
    [paintWire, WIRES.filter((wire) => !next.includes(wire))],
    [paintFeed, fed],
    [paintWire, next],
    [paintNode, NODED],
    [paintPin, PINS],
    [paintChip, PAD_LIST],
  ];
  pen.context.translate(SHEET_PAD + LEAD, SHEET_PAD + HEAD_HEIGHT + HEADER);
  for (const [paint, items] of layers) {
    for (const item of items) {
      paint(pen, item);
    }
  }
};

/**
A card painted whole: its box, the head and the board.
*/
const paintCard = (pen) => {
  const { context } = pen;
  context.setTransform(TEXEL, 0, 0, TEXEL, 0, 0);
  context.clearRect(0, 0, SHEET_WIDTH, SHEET_HEIGHT);
  paintFrame(pen);
  paintHead(pen);
  paintBoard(pen);
};

/**
The faces' fonts, the page's own.
*/
const fontsOf = () => {
  const style = globalThis.getComputedStyle(root);
  const mono = style.getPropertyValue('--ui-font-mono');
  const sans = style.getPropertyValue('--ui-font-sans');
  return {
    bold: `700 10px ${mono}`,
    mono: `11px ${mono}`,
    name: `600 12px ${sans}`,
    small: `10px ${mono}`,
    tiny: `8px ${mono}`,
  };
};

/**
The card's face repainted when what it shows has changed: the thread's state and words, the selection, the theme.
*/
const paintFace = (entry, thread) => {
  const { face } = entry;
  const next = [
    thread.name,
    thread.state,
    thread.activity,
    thread.anchor.selector,
    isOn(thread),
    hasLane(thread.anchor),
    state.theme,
  ].join('|');
  if (next === face.look) {
    return next;
  }
  const context = face.canvas.getContext('2d');
  Object.assign(context, { textBaseline: 'middle' });
  paintCard({ context, fonts: fontsOf(), thread });
  face.map.needsUpdate = true;
  return next;
};

// ─── the panels below the frame: the agent's controls and the tab's machine ──────────────────────
const panels = d3.create('div').attr('class', 'stack-panels');
const STATUS_WORDS = 4;
// the agent's moves, each the machine event it needs; delete is the either-side event
const AGENT_MOVES = [
  { event: 'agent.read', type: 'read' },
  { event: 'agent.status', type: 'status', words: true },
  { event: 'agent.reply', type: 'reply', words: true },
  { event: 'agent.resolve', type: 'resolve' },
  { event: 'delete', type: 'delete' },
];
const agentNode = panels
  .append('div')
  .attr('aria-label', 'act as the agent')
  .attr('class', 'chart-frame stack-agent')
  .attr('role', 'group');
agentNode.append('span').attr('class', 'stack-name').text('act as the agent');
agentNode
  .append('p')
  .attr('class', 'docs-note')
  .text("No agent is wired to this page: these send the agent's moves.");
const agentOf = agentNode.append('span').attr('class', 'stack-anchor');
const agentRow = agentNode.append('div').attr('class', 'stack-moves');

/**
Send the agent's move on the selected thread: linked to the page's hud server, to it as the agent's own request; local (the owner's choice, or no server on the page), to the page's hud as `hud:agent`, which applies it to the threads the layer holds.
*/
const sendAgent = async (type, field) => {
  const text = field ? field.property('value').trim() : '';
  const said = type === 'status' ? text.split(/\s+/u, STATUS_WORDS).join(' ') : text;
  const id = state.selected;
  if (tab.value.link === 'server') {
    await fetch(`/__hud/${type}`, { body: JSON.stringify({ id, text: said }), method: 'POST' });
  } else {
    globalThis.document
      .querySelector('hud-link')
      ?.dispatchEvent(
        new CustomEvent('hud:agent', { cancelable: true, detail: { id, text: said, type } }),
      );
  }
  field?.property('value', '');
};
const agentMoves = AGENT_MOVES.map((move) => {
  const cell = agentRow.append('div').attr('class', 'stack-move');
  const field = move.words
    ? cell
        .append('input')
        .attr('aria-label', `${move.type} text`)
        .attr('class', 'stack-input')
        .attr('placeholder', move.type)
        .attr('type', 'text')
    : undefined;
  const button = cell
    .append('button')
    .attr('class', `sim-button ${move.event === 'delete' ? 'is-either' : 'is-agent'}`)
    .attr('type', 'button')
    .text(move.type);
  button.on('click', () => sendAgent(move.type, field));
  return { button, field, move };
});

/**
The controls for the selected thread: each enabled while the thread machine takes its event from the thread's state, as the board's pins are lit.
*/
const fillAgent = () => {
  const thread = live.threads.find(({ id }) => id === state.selected);
  const taken = thread ? takes(thread.state) : new Map();
  agentOf.text(thread ? thread.state : 'select a thread to act as the agent');
  for (const { button, field, move } of agentMoves) {
    const isBlank = move.type === 'reply' && field.property('value').trim() === '';
    button.property('disabled', !taken.has(move.event) || isBlank);
  }
};
for (const { field } of agentMoves) {
  field?.on('input', fillAgent);
}
const tabNode = panels.append('div').attr('class', 'chart-frame stack-tab').attr('role', 'group');
tabNode.append('span').attr('class', 'stack-name').text('layer');
tabNode
  .append('span')
  .attr('class', 'stack-anchor')
  .text(`this tab · ${globalThis.location.pathname}`);
root.after(panels.node());

/**
Whether the state is the one its region is in.
*/
const isTabOn = (id) => {
  const [region, leaf] = id.split('.', 2);
  return tab.value[region] === leaf;
};

/**
The tab's regions as labelled rows of chips, the current state of each lit.
*/
const fillTab = () => {
  const rows = tabNode
    .selectAll('.stack-region')
    .data(layerData.parallel)
    .join((added) => {
      const row = added.append('div').attr('class', 'stack-region');
      row.append('span').attr('class', 'stack-region-name');
      return row;
    });
  rows.select('.stack-region-name').text((region) => layerNode(region).label);
  rows
    .selectAll('.stack-part')
    .data((region) => statesOf(region))
    .join('span')
    .attr('class', 'stack-part is-chip')
    .attr('title', (id) => layerNode(id).doc)
    .classed('is-on', isTabOn)
    .text((id) => layerNode(id).label);
  tabNode.attr(
    'aria-label',
    `this tab: ${layerData.parallel.map((region) => `${region} ${tab.value[region]}`).join(', ')}`,
  );
};

const FACES = new Map([
  ['draft', ['bg', 'accent']],
  ['open', ['accent', 'accent-fg']],
  ['orphan', ['bg', 'accent']],
  ['resolved', ['surface', 'fg-muted']],
]);

/**
The coin's outline when it is not an open one: dashed for an orphan or a draft, a hairline for a resolved one.
*/
const outline = (context, kind) => {
  if (kind === 'open') {
    return;
  }
  const isHairline = kind === 'resolved';
  context.strokeStyle = tone(isHairline ? 'border-strong' : 'accent').css;
  context.lineWidth = FACE_RING;
  context.setLineDash(isHairline ? [] : FACE_DASH);
  context.beginPath();
  context.arc(FACE_MID, FACE_MID, FACE_MID - FACE_RING, 0, DOUBLE * Math.PI);
  context.stroke();
};

/**
The coin's face and rim, painted from the tokens; only when its look has changed.
*/
const drawFace = (context, kind, label) => {
  const [fill, ink] = FACES.get(kind);
  const mono = globalThis.getComputedStyle(root).getPropertyValue('--ui-font-mono');
  context.fillStyle = tone(fill).css;
  context.fillRect(0, 0, FACE_PX, FACE_PX);
  outline(context, kind);
  context.fillStyle = tone(ink).css;
  context.font = `700 ${FACE_FONT}px ${mono}`;
  Object.assign(context, { textAlign: 'center', textBaseline: 'middle' });
  context.fillText(label, FACE_MID, FACE_MID);
};

const paintAs = ({ coin, look }, kind, label) => {
  const next = `${kind}|${label}|${state.theme}`;
  if (next === look) {
    return look;
  }
  drawFace(coin.canvas.getContext('2d'), kind, label);
  coin.map.needsUpdate = true;
  coin.body.material.color.copy(tone(kind === 'open' ? 'accent' : 'border-strong').color);
  if (kind === 'open') {
    coin.body.material.color.multiplyScalar(RIM_SHADE);
  }
  return next;
};

const paintCoin = (entry, thread) => paintAs(entry, kindOf(thread), labelOf(thread));

/**
A box's dashed rectangle on the page plane, in the material given.
*/
const drawBox = (box, anchor, material) => {
  const { across, down, height, width } = boxOf(anchor);
  const edge = box.getObjectByName('edge');
  box.getObjectByName('tint').scale.set(width, height, 1);
  edge.geometry.dispose();
  edge.geometry = outlineOf(width, height);
  edge.material = material;
  edge.computeLineDistances();
  box.position.set(...spot(across + width * HALF, down + height * HALF, BOX_RAISE));
};

/**
A box thread's dashed rectangle on the page plane.
*/
const fillBox = ({ box }, thread) => {
  drawBox(box, thread.anchor, isOn(thread) ? mats.boxSel : mats.boxLine);
  box.visible =
    Boolean(thread.anchor.width) && !hasLane(thread.anchor) && thread.state !== 'deleted';
};

/**
A stem's material: accent when selected, dashed when its anchor is gone.
*/
const stemOf = (thread) => {
  if (isOn(thread)) {
    return 'stemSel';
  }
  return hasLane(thread.anchor) ? 'stemOrphan' : 'stemLine';
};

/**
The card's face painted and its handle named: the keyboard and the screen reader get what the face shows.
*/
const fillFace = (entry, thread) => {
  entry.face.look = paintFace(entry, thread);
  entry.face.mesh.userData.name = thread.name;
  entry.card.element.setAttribute(
    'aria-label',
    `${thread.name} on ${thread.anchor.selector}: ${stateOf(thread)}`,
  );
};

/**
A thread's content: the card's head and machine, the coin's face, the pin's name, the box.
*/
const fill = (entry, thread) => {
  Object.assign(entry, { thread });
  const { across, down } = pinOf(thread.anchor);
  fillFace(entry, thread);
  entry.look = paintCoin(entry, thread);
  fillBox(entry, thread);
  entry.coin.group.userData.name = thread.name;
  entry.pin.element.setAttribute(
    'aria-label',
    `pin ${thread.name} on ${thread.anchor.selector}${goneNote(thread.anchor)} (${Math.round(across)}, ${Math.round(down)})`,
  );
  entry.stem.material = mats[stemOf(thread)];
  owners.set(entry.card.element, thread);
  owners.set(entry.pin.element, thread);
};

// ─── standing the entries in the space ───────────────────────────────────────────────────────────
/**
Where a stem leaves the coin: its back rim, the far edge from the viewer, whatever the turn.
*/
const rimOffset = () => {
  const turn = MathUtils.degToRad(state.yaw);
  return [-COIN_RADIUS * Math.sin(turn), COIN_RADIUS * Math.cos(turn)];
};

const placeCoin = (entry, thread) => {
  const { across, down } = pinOf(thread.anchor);
  const [east, north, up] = spot(across, down, PIN_RAISE);
  const [near, far] = rimOffset();
  // the coin turns against the world so its number stays upright
  entry.coin.group.position.set(east, north, up - COIN_THICK * HALF);
  entry.coin.group.rotation.set(0, 0, MathUtils.degToRad(state.yaw));
  entry.pin.position.set(east, north, up);
  entry.stem.geometry.setFromPoints([
    new Vector3(east + near, north + far, up),
    new Vector3(east + near, north + far, liftOf(thread)),
  ]);
  entry.stem.computeLineDistances();
};

/**
A card's centre: over its pin on the page, gathered over the page's centre in the stack, lifted and flat.
*/
const placeCard = (entry, thread) => {
  const pin = pinOf(thread.anchor);
  const lift = liftOf(thread);
  const across = blend(pin.across, page.width * HALF);
  const down = blend(pin.down, page.height * HALF) - SHEET_HEIGHT * HALF * (1 - state.mix);
  entry.card.position.set(...spot(across, down, lift));
  entry.slab.position.set(...spot(across, down, lift - CARD_THICK * HALF));
  entry.face.mesh.position.set(...spot(across, down, lift + FACE_RAISE));
};

/**
The light and its shadow's frustum over the entries, wherever they stand.
*/
const fitShadow = () => {
  if (entries.size === 0) {
    return;
  }
  const spots = entries
    .values()
    .flatMap(({ card, coin }) => [card.position.toArray(), coin.group.position.toArray()])
    .toArray();
  const [west, east] = d3.extent(spots, ([across]) => across);
  const [south, north] = d3.extent(spots, ([, down]) => down);
  const radius = Math.hypot(east - west, north - south) * HALF + SHADOW_PAD;
  Object.assign(key.shadow.camera, { bottom: -radius, left: -radius, right: radius, top: radius });
  key.shadow.camera.updateProjectionMatrix();
  key.target.position.set((west + east) * HALF, (south + north) * HALF, 0);
  key.position.copy(key.target.position).add(KEY_AT);
};

/**
The halo lies on the paper under the selected coin.
*/
const spotlight = () => {
  const entry = entries
    .values()
    .find(({ thread }) => thread && isOn(thread) && thread.state !== 'deleted');
  const anchor = state.draft ?? entry?.thread.anchor;
  halo.visible = Boolean(anchor);
  if (!anchor) {
    return;
  }
  const { across, down } = pinOf(anchor);
  halo.position.set(...spot(across, down, HALO_RAISE));
};

// the comment being composed: a hollow dashed coin, and its box, until it is sent or cancelled
const pending = { box: makeBox(), coin: makeCoin(), look: '' };
pending.box.visible = false;
pending.coin.group.visible = false;
space.add(pending.box, pending.coin.group);

/**
A coin lying on the page plane at the pin, turned against the world so its face stays upright.
*/
const standCoin = ({ group }, { across, down }) => {
  const [east, north, up] = spot(across, down, PIN_RAISE);
  group.position.set(east, north, up - COIN_THICK * HALF);
  group.rotation.set(0, 0, MathUtils.degToRad(state.yaw));
};

/**
The pending comment's coin (and box) on the page plane at hud's draft anchor; hidden with none.
*/
const placeDraft = () => {
  const { box, coin } = pending;
  const anchor = state.draft;
  coin.group.visible = Boolean(anchor);
  box.visible = Boolean(anchor?.width);
  if (!anchor) {
    return;
  }
  pending.look = paintAs(pending, 'draft', '');
  standCoin(coin, pinOf(anchor));
  if (anchor.width) {
    drawBox(box, anchor, mats.boxSel);
  }
};

/**
Every entry stood where the model puts it; none drawn when its thread is deleted.
*/
const placeAll = () => {
  for (const entry of entries.values()) {
    placeCoin(entry, entry.thread);
    placeCard(entry, entry.thread);
    for (const part of [
      entry.card,
      entry.coin.group,
      entry.face.mesh,
      entry.pin,
      entry.slab,
      entry.stem,
    ]) {
      part.visible = entry.thread.state !== 'deleted';
    }
  }
  for (const name of STEMS) {
    mats[name].opacity = 1 - state.mix;
  }
  placeDraft();
  spotlight();
  fitShadow();
};

/**
The page plane's size and rim, centred on the space's origin.
*/
const shape = () => {
  for (const mesh of [sheet, shade]) {
    mesh.scale.set(page.width, page.height, 1);
  }
  base.scale.set(page.width, page.height, CARD_THICK);
  rim.geometry.dispose();
  rim.geometry = outlineOf(page.width, page.height);
  rim.computeLineDistances();
};

/**
The entries follow the threads: one made for each new, one retired for each gone, all refilled.
*/
const sync = () => {
  const names = new Set(state.threads.map(({ name }) => name));
  for (const [name, entry] of entries) {
    if (names.has(name)) {
      continue;
    }
    retire(entry);
    entries.delete(name);
  }
  for (const thread of state.threads) {
    const entry = entries.get(thread.name) ?? spawn();
    entries.set(thread.name, entry);
    fill(entry, thread);
  }
};

// ─── the figure's frame ──────────────────────────────────────────────────────────────────────────
const { frame } = mount(root, {
  head: HEAD,
  legend: [
    { label: 'a point' },
    { dash: '4 3', label: 'a box' },
    { label: 'agent move' },
    { dash: '3 2.5', label: 'your move' },
  ],
  rows: tableRows(),
});
const source = frame.append('p').attr('class', 'stack-source');
const status = source.append('span');
const readout = source.append('span').attr('class', 'stack-view');
const tools = frame.append('div').attr('class', 'stack-tools');
const scroller = frame.append('div').attr('class', 'stack-scroll');
const scene = scroller
  .append('div')
  .attr(
    'aria-label',
    "hud's threads floating over their pins on the page, drawn in three.js; drag to turn it",
  )
  .attr('class', 'stack-scene')
  .attr('role', 'group')
  .attr('tabindex', 0);
scene.node().append(gl.domElement, css.domElement);

// ─── the camera, the frame loop and the readout ──────────────────────────────────────────────────
const loop = { queued: false };

const pulse = () => {
  const phase = (performance.now() % RIPPLE) / RIPPLE;
  ripple.visible = !MOTION.matches;
  ripple.scale.setScalar(COIN_RADIUS + HALO_REACH * phase);
  mats.haloRipple.opacity = 1 - phase;
};

/**
One frame: the halo's ripple, both layers, and the next frame while the ripple runs.
*/
const draw = () => {
  loop.queued = halo.visible && !MOTION.matches;
  pulse();
  gl.render(stage, camera);
  css.render(stage, camera);
  if (loop.queued) {
    globalThis.requestAnimationFrame(draw);
  }
};

/**
Ask for a frame; many asks in one tick draw once.
*/
const invalidate = () => {
  if (loop.queued) {
    return;
  }
  loop.queued = true;
  globalThis.requestAnimationFrame(draw);
};
const size = { height: 0, width: 0 };

/**
The renderers sized to the scene, when it has changed.
*/
const resize = () => {
  const { height, width } = state;
  const isSame = width === size.width && height === size.height;
  if (isSame || width <= 0 || height <= 0) {
    return;
  }
  Object.assign(size, { height, width });
  gl.setSize(width, height);
  css.setSize(width, height);
};

/**
The camera stands this many page extents off, and a unit of the plane is `zoom` px there; the world turns, the pivot pans.
*/
const aim = () => {
  const distance = TUNING.camera * Math.max(page.height, page.width);
  const { height, left, panX, panY, pitch, top, width, yaw, zoom } = state;
  camera.fov = MathUtils.radToDeg(DOUBLE * Math.atan((height * HALF) / (zoom * distance)));
  Object.assign(camera, {
    aspect: width / height || 1,
    far: distance * FAR,
    near: distance * NEAR,
  });
  camera.position.set(0, 0, distance);
  camera.updateProjectionMatrix();
  pivot.position.set((left + panX) / zoom, -(top + panY) / zoom, 0);
  space.rotation.set(-MathUtils.degToRad(pitch), 0, -MathUtils.degToRad(yaw));
  resize();
  stage.updateMatrixWorld(true);
};

const redraw = () => {
  aim();
  readout.text(
    `tilt ${Math.round(state.pitch)}° · turn ${Math.round(state.yaw)}° · zoom ${state.zoom.toFixed(ZOOM_PLACES)}`,
  );
  scene.style('height', `${state.height}px`);
  invalidate();
};

/**
Everything the model moves, stood again and drawn.
*/
const restage = () => {
  placeAll();
  redraw();
};

// ─── fitting the scene to its content ────────────────────────────────────────────────────────────
/**
Plane points on the screen, about the scene's centre.
*/
const onScreen = (corners) =>
  corners.map((corner) => {
    const [across, down] = corner.applyMatrix4(space.matrixWorld).project(camera).toArray();
    return [across * state.width * HALF, -down * state.height * HALF];
  });

/**
The corners of every card as the model stands it: over its pin on the page, gathered over the page's centre in the stack.
*/
const cardCorners = () =>
  state.threads.flatMap((thread) => {
    const pin = pinOf(thread.anchor);
    const across = blend(pin.across, page.width * HALF);
    const down = blend(pin.down, page.height * HALF) - SHEET_HEIGHT * HALF * (1 - state.mix);
    const lift = liftOf(thread);
    return [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(
      ([west, north]) =>
        new Vector3(
          ...spot(across + west * SHEET_WIDTH * HALF, down + north * SHEET_HEIGHT * HALF, lift),
        ),
    );
  });

// the strip of the page, from its top edge, the on-page fit keeps in view
const PAGE_STRIP = 80;

/**
The screen box of the page about the scene's centre, widened and raised to take in the cards when asked; `reach` is the cards' lowest edge. In the stack the box is the cards' alone, the page showing round them as far as it reaches.
*/
const hullOf = (withCards) => {
  const plane = onScreen(rectangle(page.width, page.height));
  const cards = withCards ? onScreen(cardCorners()) : [];
  const [west, east] = d3.extent([...plane, ...cards], ([across]) => across);
  const [north, south] = d3.extent(plane, ([, down]) => down);
  const [top, reach] = d3.extent(cards, ([, down]) => down);
  const isStack = withCards && state.mix > HALF;
  return {
    east,
    north: isStack ? top : Math.min(north, top ?? north),
    // on the page, the frame also keeps a strip of the page under its top edge, so a tall tower of cards never pushes the page out of view
    reach: isStack ? reach : Math.max(reach ?? north, north + PAGE_STRIP),
    south: isStack ? reach : south,
    west,
  };
};

// no fit zooms out past this: smaller, the cards cannot be read
const ZOOM_LEGIBLE = 0.5;

/**
The offset that stands the content's top edge at the frame's top margin; when the content is taller than the frame, its bottom edge at the bottom margin instead, so the tallest cards clip at the top and the page stays in view. Edges are in screen px at `zoom` (`north` and `reach` at zoom 1 when `zoom` is not 1).
*/
const edgeTop = ({ height, north, reach, zoom }) =>
  zoom * (reach - north) > height - 2 * FIT_PAD
    ? height / 2 - FIT_PAD - zoom * reach
    : FIT_PAD - height / 2 - zoom * north;

/**
The zoom, offsets and height that fill the frame with the scene as `goal` (mix, pitch, yaw) draws it. The camera moves with the zoom, so the hull is its size at zoom 1 times the zoom.
*/
const planOf = ({ east, north, reach, south, west }) => {
  // the page's top edge stays in view; a page taller than the frame runs off its bottom, but its cards do not, down to the zoom that keeps them legible
  const tall = Math.max((heightMax() - 2 * FIT_PAD) / Math.max(reach - north, 1), ZOOM_LEGIBLE);
  const wide = (state.width - 2 * FIT_PAD) / (east - west);
  const zoom = clamp(Math.min(TUNING.zoom, wide, tall), TUNING.zoomMin, TUNING.zoomMax);
  const height = Math.min(heightMax(), zoom * (south - north) + 2 * FIT_PAD);
  return {
    height,
    left: (-zoom * (west + east)) / 2,
    top: edgeTop({ height, north, reach, zoom }),
    zoom,
  };
};

/**
The plan stood in the scene and measured again: an offset moves the world under a perspective camera, so points nearer or farther shift by other amounts, and the edges are set back where the plan wanted them.
*/
const nudge = (plan, withCards) => {
  Object.assign(state, plan);
  aim();
  const { east, north, reach, west } = hullOf(withCards);
  const wanted = edgeTop({ height: plan.height, north, reach, zoom: 1 });
  return { ...plan, left: plan.left - (west + east) / 2, top: plan.top + wanted };
};

/**
The fit for `goal` as it stands, the scene left as it was.
*/
const fitOnce = (goal, withCards) => {
  const before = { ...state };
  Object.assign(state, goal, { left: 0, panX: 0, panY: 0, top: 0, zoom: 1 });
  aim();
  const first = nudge(planOf(hullOf(withCards)), withCards);
  const plan = nudge(first, withCards);
  Object.assign(state, before);
  aim();
  return { ...plan, pitch: goal.pitch };
};

// each step leans the page back further, to see more of it under the cards; zooms this close are one
const TILT_STEP = 8;
// ...but never past this, where the cards turn unreadable
const TILT_CAP = 50;
const EPSILON = 1e-6;

/**
The fit for `goal`; with threads, the lowest tilt that gives the best zoom with every card in view.
*/
const fitTo = (goal) => {
  if (state.threads.length === 0) {
    return fitOnce(goal, false);
  }
  const tries = d3
    .range(TUNING.pitch, TILT_CAP + 1, TILT_STEP)
    .map((pitch) => fitOnce({ ...goal, pitch }, true));
  const best = d3.max(tries, ({ zoom }) => zoom);
  return tries.find(({ zoom }) => zoom >= best - EPSILON);
};

/**
Fit the scene to its content, unless the view was turned or zoomed by hand; reset view fits it again.
*/
const refit = () => {
  if (!state.touched) {
    Object.assign(state, fitTo(state));
  }
};

/**
Tween the view's numbers: the model moves, every frame stands the scene again; none with reduced motion.
*/
const tween = (goal) => {
  const from = { ...state };
  scene
    .transition('view')
    .duration(MOTION.matches ? 0 : DURATION)
    .tween('view', () => (time) => {
      for (const [name, value] of Object.entries(goal)) {
        state[name] = from[name] + (value - from[name]) * time;
      }
      restage();
    });
};

// ─── the page's picture ──────────────────────────────────────────────────────────────────────────
/**
The whole document painted by the page's hud (`hud:paint`), or '' with no hud to answer or a failed paint. The figure hides itself for the dispatch, which clones the page before it returns, so the picture holds no picture of itself.
*/
const paintPage = () => {
  const host = globalThis.document.querySelector('hud-link');
  if (!host) {
    return Promise.resolve('');
  }
  return new Promise((done) => {
    // only the contents hide: the frame stays, so the picture shows where the figure sits
    const inside = root.querySelectorAll(':scope > :not(.chart-frame), :scope > .chart-frame > *');
    frame.classed('is-painting', true);
    for (const child of inside) {
      child.style.visibility = 'hidden';
    }
    host.dispatchEvent(
      new CustomEvent('hud:paint', {
        detail: {
          done,
          rect: {
            height: seen.height,
            left: -globalThis.scrollX,
            top: -globalThis.scrollY,
            width: seen.width,
          },
          scale: PAINT_SCALE * world.scale,
        },
      }),
    );
    for (const child of inside) {
      child.style.visibility = '';
    }
    frame.classed('is-painting', false);
  });
};

/**
The page plane shows its picture once it lands, true to its colours (the plane is unlit), or the bare paper without one.
*/
const showPicture = (map) => {
  mats.sheet.map?.dispose();
  mats.sheet.map = map;
  mats.sheet.color.copy(map ? WHITE : tone('bg').color);
  mats.sheet.needsUpdate = true;
  invalidate();
};

const drawPicture = async () => {
  seen.paint += 1;
  const mine = seen.paint;
  const url = await paintPage();
  const map = url ? await loader.loadAsync(url) : undefined;
  if (map) {
    Object.assign(map, {
      anisotropy: gl.capabilities.getMaxAnisotropy(),
      colorSpace: SRGBColorSpace,
    });
  }
  if (mine === seen.paint) {
    showPicture(map);
  }
};

// ─── the tools ───────────────────────────────────────────────────────────────────────────────────
const drawTools = () => {
  const lost = state.threads.filter(({ anchor }) => hasLane(anchor)).length;
  status.text(
    state.threads.length === 0
      ? EMPTY
      : `live · ${state.threads.length} threads${lost ? ` · ${lost} anchor gone` : ''}`,
  );
  tools.selectAll('button[data-view]').attr('aria-pressed', (view) => String(view === state.view));
};

const refresh = () => {
  fillAgent();
  drawTools();
  refill(root, HEAD, tableRows());
  sync();
  restage();
};

/**
The view's default camera: the lowest tilt that shows every card of the current view, unpanned.
*/
const reframe = () => {
  state.touched = false;
  const goal = { mix: Number(state.view === 'stack'), pitch: TUNING.pitch, yaw: TUNING.yaw };
  tween({ ...goal, panX: 0, panY: 0, ...fitTo(goal) });
};

const toolbar = () => {
  const views = tools.append('div').attr('class', 'sim-row').attr('role', 'group');
  views
    .selectAll('button')
    .data(['page', 'stack'])
    .join('button')
    .attr('class', 'sim-button')
    .attr('data-view', (view) => view)
    .attr('type', 'button')
    .text((view) => (view === 'page' ? 'on the page' : 'stack'))
    .on('click', (_event, view) => {
      state.view = view;
      reframe();
      drawTools();
    });
  tools
    .append('button')
    .attr('class', 'sim-button')
    .attr('type', 'button')
    .text('reset view')
    .on('click', reframe);
};

// ─── what is under the pointer: the cards by element, the coins and the page by ray ──────────────
const raycaster = new Raycaster();
const aimAt = (point) => {
  const box = gl.domElement.getBoundingClientRect();
  const ndc = new Vector2(
    ((point.x - box.left) / box.width) * DOUBLE - 1,
    1 - ((point.y - box.top) / box.height) * DOUBLE,
  );
  raycaster.setFromCamera(ndc, camera);
};

/**
The nearest coin or card face under the point, with the thread it belongs to and the ray's hit.
*/
const targetAt = (point) => {
  aimAt(point);
  const objects = entries
    .values()
    .flatMap(({ coin, face }) => [coin.group, face.mesh])
    .filter(({ visible }) => visible)
    .toArray();
  const [hit] = raycaster.intersectObjects(objects, true);
  const owner = hit?.object.userData.name ? hit.object : hit?.object.parent;
  return (
    hit && { hit, isCard: owner === hit.object, thread: entries.get(owner.userData.name).thread }
  );
};

/**
The page's point under the ray, in the document's px.
*/
const pageAt = (point) => {
  aimAt(point);
  const [hit] = raycaster.intersectObject(sheet);
  return (
    hit && {
      part: 'page',
      ...pair(
        Math.round((hit.uv.x * page.width) / world.scale),
        Math.round(((1 - hit.uv.y) * page.height) / world.scale),
      ),
    }
  );
};

/**
What a ray hit on a card face: the chip it lands in, else the card.
*/
const partAt = ({ uv }) => {
  const across = uv.x * SHEET_WIDTH - SHEET_PAD - LEAD;
  const down = (1 - uv.y) * SHEET_HEIGHT - SHEET_PAD - HEAD_HEIGHT - HEADER;
  const chip = PAD_LIST.find(
    (part) =>
      across >= part.across &&
      across <= part.across + part.width &&
      down >= part.down &&
      down <= part.down + part.height,
  );
  return chip ? `chip ${chip.label}` : 'card';
};

const hitAt = (point) => {
  const target = targetAt(point);
  const { id, name } = target?.thread ?? {};
  return target
    ? { id, name, part: target.isCard ? partAt(target.hit) : 'coin' }
    : (pageAt(point) ?? { part: 'figure' });
};

/**
What hud attaches to a comment made over the figure: the canvas cannot be read as elements, so the figure says what it shows.
*/
const contextOf = (point) => ({
  camera: {
    pan: Object.fromEntries([
      ['x', Math.round(state.panX)],
      ['y', Math.round(state.panY)],
    ]),
    tilt: Math.round(state.pitch),
    turn: Math.round(state.yaw),
    zoom: Number(state.zoom.toFixed(ZOOM_PLACES)),
  },
  figure: FIGURE,
  hit: hitAt(point),
  tab: tab.value,
  threads: state.threads.length,
  view: state.view,
});
root.addEventListener(
  'hud:context',
  ({ detail }) => {
    detail.attach(contextOf(detail.point));
  },
  { capture: true },
);

// ─── orbit, zoom and keys ────────────────────────────────────────────────────────────────────────
const pointers = new Map();
const drag = { moved: false, travel: 0 };

const spin = (yaw, pitch) => {
  state.touched = true;
  state.yaw += yaw;
  state.pitch = clamp(state.pitch - pitch, TUNING.pitchMin, TUNING.pitchMax);
};

const zoomBy = (factor) => {
  state.touched = true;
  state.zoom = clamp(state.zoom * factor, TUNING.zoomMin, TUNING.zoomMax);
};

const gap = (from, to) => Math.hypot(from.left - to.left, from.top - to.top);

const pan = (across, down) => {
  state.touched = true;
  state.panX += across;
  state.panY += down;
};

/**
One pointer turns the page once it has gone past the slop, or pans it with shift or the right or middle button; two pinch and pan it.
*/
const orbit = (before, after, isPan) => {
  drag.travel += Math.abs(after.left - before.left) + Math.abs(after.top - before.top);
  drag.moved ||= drag.travel > SLOP;
  if (!drag.moved) {
    return;
  }
  if (isPan) {
    pan(after.left - before.left, after.top - before.top);
  } else {
    spin((before.left - after.left) * ORBIT_RATE, (after.top - before.top) * ORBIT_RATE);
  }
};

/**
Two pointers pinch and pan (the midpoint moves half of this one's step); one orbits, or pans with shift or the right or middle button down.
*/
const steer = (event, [before, after], other) => {
  if (!other) {
    orbit(before, after, event.shiftKey || event.buttons > 1);
    return;
  }
  zoomBy(gap(after, other) / (gap(before, other) || 1));
  pan((after.left - before.left) * HALF, (after.top - before.top) * HALF);
};

const onMove = (event) => {
  const before = pointers.get(event.pointerId);
  if (!before) {
    return;
  }
  const after = { left: event.clientX, top: event.clientY };
  const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
  pointers.set(event.pointerId, after);
  steer(event, [before, after], other);
  restage();
};

const onUp = (event) => {
  pointers.delete(event.pointerId);
};

const KEYS = new Map([
  ['ArrowDown', [0, KEY_STEP]],
  ['ArrowLeft', [KEY_STEP, 0]],
  ['ArrowRight', [-KEY_STEP, 0]],
  ['ArrowUp', [0, -KEY_STEP]],
]);

/**
Ask the page's hud to show a thread in its own panel; it answers with `hud:select`.
*/
const show = (thread) => {
  globalThis.document
    .querySelector('hud-link')
    ?.dispatchEvent(new CustomEvent('hud:show', { detail: { id: thread.id } }));
};

/**
The thread a click lands on: a card or a pin's button by element, a coin by ray.
*/
const threadAt = (event) =>
  owners.get(event.target.closest('.stack-card, .stack-pin')) ??
  (event.target === gl.domElement || event.target === scene.node()
    ? targetAt(pair(event.clientX, event.clientY))?.thread
    : undefined);

scene
  .on('pointerdown', (event) => {
    if (pointers.size === 0) {
      Object.assign(drag, { moved: false, travel: 0 });
    }
    pointers.set(event.pointerId, { left: event.clientX, top: event.clientY });
  })
  .on(
    'click',
    (event) => {
      if (drag.moved) {
        event.stopPropagation();
      }
    },
    true,
  )
  .on('click', (event) => {
    const thread = threadAt(event);
    return thread && show(thread);
  })
  .on('contextmenu', (event) => {
    event.preventDefault();
  })
  .on('wheel', (event) => {
    event.preventDefault();
    zoomBy(Math.exp(-event.deltaY * WHEEL_RATE));
    restage();
  })
  .on('keydown', (event) => {
    if (event.target !== scene.node() || !KEYS.has(event.key)) {
      return;
    }
    event.preventDefault();
    spin(...KEYS.get(event.key));
    restage();
  })
  .on('keydown.show', (event) => {
    if (!event.target.matches('.stack-card') || !['Enter', ' '].includes(event.key)) {
      return;
    }
    event.preventDefault();
    show(owners.get(event.target));
  });
d3.select(globalThis)
  .on('pointermove.stack', onMove)
  .on('pointerup.stack pointercancel.stack', onUp);

// ─── the live threads ────────────────────────────────────────────────────────────────────────────
/**
A hud thread as the figure draws it, its card laid out.
*/
const model = (thread, index) => {
  const built = {
    activity: thread.activity,
    anchor: {
      selector: thread.selector,
      ...pair(thread.x, thread.y),
      ...(thread.width && { height: thread.height, width: thread.width }),
    },
    id: thread.id,
    name: `#${index + 1}`,
    state: thread.state,
  };
  return { ...built, ...layout(built) };
};

/**
The figure's threads for hud's, each whose anchor is gone given its place in the lane.
*/
const modelsOf = (shown) => {
  const gone = shown.filter((thread) => !ensure(thread.selector));
  return shown.map((thread, index) => {
    const built = model(thread, index);
    if (gone.includes(thread)) {
      lanes.set(built.anchor, gone.indexOf(thread));
    }
    return built;
  });
};

/**
Draw hud's threads for this page, as hud's filter shows them.
*/
const applyFrame = (incoming) => {
  state.threads = modelsOf(
    incoming.filter(
      (thread) =>
        thread.page === page.path && (filter.resolved === 'shown' || thread.status === 'open'),
    ),
  );
  refit();
  live.threads = incoming;
  refresh();
};

// ─── start ───────────────────────────────────────────────────────────────────────────────────────
toolbar();
fillTab();
fillAgent();
/**
Select a thread: the cards ease from where they stand to their bands, the selected one up to the top.
*/
const choose = (id) => {
  const isNew = id !== state.selected;
  if (isNew) {
    rise.from = new Map(state.threads.map((thread) => [thread.id, liftOf(thread)]));
    rise.time = 0;
  }
  state.selected = id;
  refresh();
  scene
    .transition('rise')
    .duration(isNew && !MOTION.matches ? DURATION : 0)
    .tween('rise', () => (time) => {
      rise.time = isNew ? time : 1;
      restage();
    });
};
globalThis.document.addEventListener('hud:select', ({ detail }) => {
  choose(detail.id);
});
// the tab's own machine: hud says its value on mount and after every transition
globalThis.document.addEventListener('hud:state', ({ detail }) => {
  tab.value = detail.value;
  fillTab();
  // the figure draws the threads hud's panel shows: its resolved filter, followed live
  if (detail.value.resolved !== filter.resolved) {
    filter.resolved = detail.value.resolved;
    applyFrame(live.threads);
  }
  if (JSON.stringify(detail.draft) === JSON.stringify(state.draft)) {
    return;
  }
  state.draft = detail.draft;
  restage();
});

/**
The theme moved: the tokens are read again, the coins repainted, the page's picture taken again.
*/
const retheme = () => {
  skin();
  refresh();
  drawPicture();
};
const themes = new globalThis.MutationObserver(retheme);
themes.observe(globalThis.document.documentElement, {
  attributeFilter: ['data-theme'],
  attributes: true,
});
globalThis.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', retheme);

/**
Survey the document once its fonts are in, and again whenever its size has moved: the plane takes the document's shape, the threads their places on it, the fit and the picture follow.
*/
const resurvey = async () => {
  await globalThis.document.fonts.ready;
  const { scrollHeight, scrollWidth } = globalThis.document.documentElement;
  if (Math.hypot(scrollHeight - seen.height, scrollWidth - seen.width) < SETTLE) {
    return;
  }
  Object.assign(seen, { height: scrollHeight, width: scrollWidth });
  survey();
  shape();
  applyFrame(live.threads);
  await drawPicture();
};
const settle = () => {
  clearTimeout(seen.timer);
  seen.timer = setTimeout(resurvey, DEBOUNCE);
};
const growth = new globalThis.ResizeObserver(settle);
growth.observe(globalThis.document.body);
settle();
live.draw = applyFrame;
applyFrame(live.threads);
const watcher = new globalThis.ResizeObserver(() => {
  const { clientWidth } = scene.node();
  if (clientWidth === state.width) {
    return;
  }
  state.width = clientWidth;
  refit();
  refresh();
});
watcher.observe(scene.node());
