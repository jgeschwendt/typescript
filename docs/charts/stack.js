// hud's threads over their pins, in three.js: the page is a textured plane in the world, each pin a coin on it casting a
// soft shadow, each thread a card floating flat over its pin, its face the thread machine's states (docs/data/hud-thread.json,
// pinned to the machine by a test) with the thread's lit. WebGL draws everything, in one depth buffer: the page, coins,
// halo, stems, boxes and each card's slab and face (a texture painted from the card's content). Each card and pin also has
// an invisible element in a CSS3D layer over it, for the keyboard and the screen reader. Everything else is the page's
// `<hud-link>` (host.js): its `threads` and `resolved` filter are what the figure draws, its painter (`shoot`) the page's
// picture, a click sets its `selected`, which opens the thread in its panel and lights the card, and hud's `hud:context`
// asks for what the canvas shows under the pointer.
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
import { hud, isSample, link } from './host.js';
import { d3, load, mount, refill } from './library.js';

const root = globalThis.document.querySelector('#thread-stack');
const machine = await load('hud-thread.json');
// the tilt is the page's lean back from facing the viewer, in degrees; the camera stands this many page extents away
const PITCH = 33;
const PITCH_MAX = 82;
const CAMERA = 1.3;
const ZOOM = 1.25;
const ZOOM_MAX = 2.6;
const ZOOM_MIN = 0.1;
const TUNING = {
  camera: CAMERA,
  pitch: PITCH,
  pitchMax: PITCH_MAX,
  pitchMin: 0,
  yaw: 0,
  zoom: ZOOM,
  zoomMax: ZOOM_MAX,
  zoomMin: ZOOM_MIN,
};
const PAGE_WIDTH = 720;
const page = { height: 0, width: PAGE_WIDTH };
const HEAD = ['thread', 'anchor', 'state', 'status'];
const EMPTY = 'no threads yet — press c, then pick an element to add one';
const MOTION = globalThis.matchMedia('(prefers-reduced-motion: reduce)');
const FIGURE = 'threads-on-the-page';
const byElement = new Map();
// the page's picture is painted at this many device pixels per page unit
const PAINT_SCALE = 2;
const MIN_SIZE = 2;
// a thread with no point sits at its element's centre, in percent, as hud's pins put it
const MIDDLE = 50;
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
The plane box of the element `selector` names, as hud-link itself finds it (`resolve`, `isVisible`); false when it is not drawn.
*/
const ensure = (selector) => {
  if (!byElement.has(selector)) {
    const node = hud.resolve(selector);
    byElement.set(selector, Boolean(node) && hud.isVisible(node) && planeBox(node));
  }
  return byElement.get(selector);
};

/**
Take the document's layout as `seen` holds it: the whole document onto the plane, the plane the document's shape.
*/
const survey = () => {
  world.scale = page.width / seen.width;
  page.height = Math.round(seen.height * world.scale);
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
// the layers over the page plane, each a height above it: base is the plane itself, where the coins rest with their halos;
// cards the threads' cards one above the other with a gap between; active the selected card's lift over the others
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
// the scene is fitted to its content with this much room round it, and is never taller than three quarters of the
// viewport: a phone's page is narrow and tall, and needs the room to show its top cards
const FIT_PAD = 24;
const VIEWPORT_SHARE = 0.75;
const heightMax = () => globalThis.innerHeight * VIEWPORT_SHARE;
const GAP = 8;
// the lane of threads whose anchor is gone: the page's right margin, a card's room apiece
const LANE_GAP = 24;
const GONE = ' · anchor gone';

// ─── a card's face: its name and anchor, then the thread machine with the thread's state lit ─────
// the turn's groups side by side, each a chip per receipt; under them the work's chips, then the ends
const SHEET_PAD = 12;
const SHEET_WIDTH = 320;
const LINE_HEIGHT = 16;
const CHIP_HEIGHT = 20;
const GROUP_TITLE = 18;
const GROUP_HEIGHT = GROUP_TITLE + CHIP_HEIGHT + GAP;
const GROUPS_TOP = SHEET_PAD + LINE_HEIGHT + GAP;
const LAST_TOP = GROUPS_TOP + GROUP_HEIGHT + GAP;
const SHEET_HEIGHT = LAST_TOP + CHIP_HEIGHT + SHEET_PAD;
const LANE_STEP = SHEET_HEIGHT + 2 * GAP;
const COLUMN = (SHEET_WIDTH - 2 * SHEET_PAD - GAP) / machine.groups.length;
// the status chip's spinner: its radius and its inset from the chip's left edge
const SPIN_RADIUS = 4;
const SPIN_INSET = 6;
const SPIN_ROOM = 2 * (SPIN_INSET + SPIN_RADIUS);
// the last row: the work's `idle`, its `status` as wide as the ends leave it, for the agent's words, then the ends
const IDLE_WIDTH = 44;
const END_WIDTH = 76;
const ENDS_LEFT = SHEET_WIDTH - SHEET_PAD - machine.ends.length * (END_WIDTH + GAP) + GAP;
const STATUS_WIDTH = ENDS_LEFT - GAP - (SHEET_PAD + IDLE_WIDTH + GAP);

/**
Each chip on the face, its `id` the machine's state and its box in card px: a turn group's receipts, the work's states, and the ends.
*/
const CHIPS = [
  ...machine.groups.flatMap(({ name, states }, column) => {
    const left = SHEET_PAD + column * (COLUMN + GAP);
    const width = (COLUMN - (states.length + 1) * GAP) / states.length;
    return states.map((state, index) => ({
      box: [left + GAP + index * (width + GAP), GROUPS_TOP + GROUP_TITLE, width, CHIP_HEIGHT],
      id: `${name} · ${state}`,
      label: state,
      region: 'turn',
    }));
  }),
  ...machine.work.map((work, index) => ({
    box: [
      SHEET_PAD + index * (IDLE_WIDTH + GAP),
      LAST_TOP,
      index === 0 ? IDLE_WIDTH : STATUS_WIDTH,
      CHIP_HEIGHT,
    ],
    id: work,
    label: work,
    region: 'work',
  })),
  ...machine.ends.map((end, index) => ({
    box: [ENDS_LEFT + index * (END_WIDTH + GAP), LAST_TOP, END_WIDTH, CHIP_HEIGHT],
    id: end,
    label: end,
    region: 'turn',
  })),
];
const GROUP_BOXES = machine.groups.map(({ name }, column) => ({
  box: [SHEET_PAD + column * (COLUMN + GAP), GROUPS_TOP, COLUMN, GROUP_HEIGHT],
  name,
}));

/**
A thread's state in the thread chart's words, as the server's machine names it from the stored fields.
*/
const stateOf = ({ read, status, turn }) =>
  status === 'open' ? `waiting on ${turn} · ${read ? 'read' : 'unread'}` : status;

/**
The work region's state: while open, `status` with the agent's words in flight, else `idle`; none once resolved.
*/
const workOf = ({ activity, status }) => {
  if (status !== 'open') {
    return '';
  }
  return typeof activity === 'string' ? 'status' : 'idle';
};

const state = {
  height: heightMax(),
  left: 0,
  mix: 0,
  // the hand's pan, screen pixels, on top of the fit's offsets
  panX: 0,
  panY: 0,
  pitch: TUNING.pitch,
  selected: link.selected,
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
    across: element.x + (element.width * (anchor.x + anchor.width)) / FULL,
    down: element.y + (element.height * (anchor.y + anchor.height)) / FULL,
  };
};

const anchorText = ({ anchor }) =>
  `${anchor.selector} · left ${anchor.x} top ${anchor.y}${
    anchor.width ? ` · width ${anchor.width} height ${anchor.height}` : ''
  }${goneNote(anchor)}`;
const tableRows = () =>
  state.threads.map((thread) => [
    thread.name,
    anchorText(thread),
    thread.state,
    thread.activity ?? 'none',
  ]);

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
A coin's look: an orphan is a dashed outline on the paper, else the look hud-link gives its pin.
*/
const kindOf = (thread) => (hasLane(thread.anchor) ? 'orphan' : thread.look);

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

// ─── a card's face, painted on its canvas: the card's px scaled up by TEXEL ──────────────────────
const CHIP_RADIUS = 4;
const HAIRLINE = 1;
const ORPHAN_ALPHA = 0.7;
const ORPHAN_DASH_LENGTH = 6;
const ORPHAN_DASH = [ORPHAN_DASH_LENGTH, ORPHAN_DASH_LENGTH / DOUBLE];
const RING = 2;
const SPIN_SWEEP = 1.5;

/**
Whether the chip is the thread's state: its turn's, or its work's.
*/
const isLit = (thread, chip) => (chip.region === 'work' ? thread.work : thread.state) === chip.id;

/**
Whether the chip is the status one while the agent's work is in flight, spinner and all.
*/
const isBusy = (thread, chip) => chip.id === 'status' && thread.work === 'status';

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
A text cut to fit `room` px in the context's font, ending in an ellipsis when it was longer.
*/
const fit = (context, text, room) => {
  if (context.measureText(text).width <= room) {
    return text;
  }
  const cut = [...text].findLastIndex(
    (_char, index) => context.measureText(`${text.slice(0, index)}…`).width <= room,
  );
  return `${text.slice(0, Math.max(cut, 0))}…`;
};

/**
The status chip's spinner, a ring with a gap, at the chip's left edge.
*/
const spinner = (context, [across, down, , height], color) => {
  context.beginPath();
  context.arc(
    across + SPIN_INSET + SPIN_RADIUS,
    down + height * HALF,
    SPIN_RADIUS,
    0,
    SPIN_SWEEP * Math.PI,
  );
  Object.assign(context, { lineWidth: RING, strokeStyle: color });
  context.setLineDash([]);
  context.stroke();
};

/**
A turn group's outline and name, lit when the thread's state is one of its receipts.
*/
const paintGroup = ({ context, fonts, thread }, group) => {
  const isActive = thread.state.startsWith(group.name);
  const [across, down, width, height] = group.box;
  roundBox(context, [across + HALF, down + HALF, width - 1, height - 1], {
    radius: CHIP_RADIUS,
    stroke: tone(isActive ? 'border-strong' : 'border').css,
  });
  words(context, [group.name, across + GAP, down + GROUP_TITLE * HALF + 1], {
    align: 'left',
    color: tone(isActive ? 'fg' : 'fg-muted').css,
    font: fonts.small,
  });
};

/**
A chip's fill and label, the accent when the thread is in its state; the status chip, busy, shows the agent's words beside its spinner.
*/
const paintChip = ({ context, fonts, thread }, chip) => {
  const isActive = isLit(thread, chip);
  const isWorking = isBusy(thread, chip);
  const [across, down, width, height] = chip.box;
  roundBox(context, [across + HALF, down + HALF, width - 1, height - 1], {
    fill: tone(isActive ? 'accent' : 'surface').css,
    radius: CHIP_RADIUS,
    stroke: tone(isActive ? 'accent' : 'border').css,
  });
  const room = isWorking ? SPIN_ROOM : 0;
  context.font = isActive ? fonts.bold : fonts.small;
  const text = isWorking ? fit(context, thread.activity, width - room - GAP) : chip.label;
  words(context, [text, across + (width + room) * HALF, down + height * HALF], {
    align: 'center',
    color: tone(isActive ? 'accent-fg' : 'fg-muted').css,
    font: context.font,
  });
  if (isWorking) {
    spinner(context, chip.box, tone('accent-fg').css);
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
The head's one line: the name, then the anchor's selector in what room is left.
*/
const paintHead = ({ context, fonts, thread }) => {
  const down = SHEET_PAD + LINE_HEIGHT * HALF;
  words(context, [thread.name, SHEET_PAD, down], {
    align: 'left',
    color: tone('fg').css,
    font: fonts.name,
  });
  const across = SHEET_PAD + context.measureText(thread.name).width + GAP;
  context.font = fonts.mono;
  words(
    context,
    [fit(context, thread.anchor.selector, SHEET_WIDTH - SHEET_PAD - across), across, down],
    {
      align: 'left',
      color: tone('fg-muted').css,
      font: fonts.mono,
    },
  );
};

/**
A card painted whole: its box, the head, the groups and the chips.
*/
const paintCard = (pen) => {
  const { context } = pen;
  context.setTransform(TEXEL, 0, 0, TEXEL, 0, 0);
  context.clearRect(0, 0, SHEET_WIDTH, SHEET_HEIGHT);
  paintFrame(pen);
  paintHead(pen);
  for (const group of GROUP_BOXES) {
    paintGroup(pen, group);
  }
  for (const chip of CHIPS) {
    paintChip(pen, chip);
  }
};

/**
The faces' fonts, the page's own; nothing under 12px.
*/
const fontsOf = () => {
  const style = globalThis.getComputedStyle(root);
  const mono = style.getPropertyValue('--ui-font-mono');
  const sans = style.getPropertyValue('--ui-font-sans');
  return {
    bold: `700 12px ${mono}`,
    mono: `12px ${mono}`,
    name: `600 13px ${sans}`,
    small: `12px ${mono}`,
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
    thread.work,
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

// a coin's fill and ink by its look, as hud-link draws its pins: the user's unread move filled with the accent, a read
// one outlined in it, the agent's move a hairline, a resolved one muted and dashed, an orphan dashed in the accent
const FACES = new Map([
  ['agent', ['bg', 'fg-muted']],
  ['orphan', ['bg', 'accent']],
  ['read', ['bg', 'accent']],
  ['resolved', ['surface', 'fg-muted']],
  ['unread', ['accent', 'accent-fg']],
  ['work', ['bg', 'fg-muted']],
]);
const RINGS = new Map([
  ['agent', ['border-strong', []]],
  ['orphan', ['accent', FACE_DASH]],
  ['read', ['accent', []]],
  ['resolved', ['border-strong', FACE_DASH]],
  ['work', ['border-strong', []]],
]);

/**
The coin's outline, but on an unread one, which is filled.
*/
const outline = (context, kind) => {
  if (!RINGS.has(kind)) {
    return;
  }
  const [color, dash] = RINGS.get(kind);
  context.strokeStyle = tone(color).css;
  context.lineWidth = FACE_RING;
  context.setLineDash(dash);
  context.beginPath();
  context.arc(FACE_MID, FACE_MID, FACE_MID - FACE_RING, 0, DOUBLE * Math.PI);
  context.stroke();
};

/**
The coin's face and rim, painted from the tokens.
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

/**
The coin painted, only when its look has changed; its body the accent, shaded, while it is the user's move.
*/
const paintCoin = ({ coin, look }, thread) => {
  const kind = kindOf(thread);
  const next = `${kind}|${thread.label}|${state.theme}`;
  if (next === look) {
    return look;
  }
  drawFace(coin.canvas.getContext('2d'), kind, thread.label);
  coin.map.needsUpdate = true;
  const isYours = kind === 'unread' || kind === 'read';
  const body = tone(isYours ? 'accent' : 'border-strong').color;
  coin.body.material.color.copy(body).multiplyScalar(isYours ? RIM_SHADE : 1);
  return next;
};

/**
A box thread's dashed rectangle on the page plane, the accent when selected.
*/
const fillBox = ({ box }, thread) => {
  const { across, down, height, width } = boxOf(thread.anchor);
  const edge = box.getObjectByName('edge');
  box.getObjectByName('tint').scale.set(width, height, 1);
  edge.geometry.dispose();
  edge.geometry = outlineOf(width, height);
  edge.material = isOn(thread) ? mats.boxSel : mats.boxLine;
  edge.computeLineDistances();
  box.position.set(...spot(across + width * HALF, down + height * HALF, BOX_RAISE));
  box.visible = Boolean(thread.anchor.width) && !hasLane(thread.anchor);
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
A thread's content: the card's face and its handle's name, the coin's face, the pin's name, the box; the keyboard and the screen reader get what the face shows.
*/
const fill = (entry, thread) => {
  const { across, down } = pinOf(thread.anchor);
  const doing = thread.work === 'status' ? ` · ${thread.activity}` : '';
  const { card, coin, face, pin } = entry;
  Object.assign(entry, { look: paintCoin(entry, thread), thread });
  face.look = paintFace(entry, thread);
  face.mesh.userData.id = thread.id;
  coin.group.userData.id = thread.id;
  card.element.setAttribute(
    'aria-label',
    `${thread.name} on ${thread.anchor.selector}: ${thread.state}${doing}`,
  );
  pin.element.setAttribute(
    'aria-label',
    `pin ${thread.name} on ${thread.anchor.selector}${goneNote(thread.anchor)} (${Math.round(across)}, ${Math.round(down)})`,
  );
  fillBox(entry, thread);
  entry.stem.material = mats[stemOf(thread)];
  for (const handle of [card, pin]) {
    owners.set(handle.element, thread);
  }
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
  const entry = entries.values().find(({ thread }) => thread && isOn(thread));
  halo.visible = Boolean(entry);
  if (!entry) {
    return;
  }
  const { across, down } = pinOf(entry.thread.anchor);
  halo.position.set(...spot(across, down, HALO_RAISE));
};

/**
Every entry stood where the model puts it.
*/
const placeAll = () => {
  for (const entry of entries.values()) {
    placeCoin(entry, entry.thread);
    placeCard(entry, entry.thread);
  }
  for (const name of STEMS) {
    mats[name].opacity = 1 - state.mix;
  }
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
  const ids = new Set(state.threads.map(({ id }) => id));
  for (const [id, entry] of entries) {
    if (ids.has(id)) {
      continue;
    }
    retire(entry);
    entries.delete(id);
  }
  for (const thread of state.threads) {
    const entry = entries.get(thread.id) ?? spawn();
    entries.set(thread.id, entry);
    fill(entry, thread);
  }
};

// ─── the figure's frame ──────────────────────────────────────────────────────────────────────────
const frame = mount(root, {
  head: HEAD,
  legend: [{ label: 'a point' }, { dash: '4 3', label: 'a box' }],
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
    // how far the content overruns the frame, which clips its top
    spill: Math.max(0, zoom * (reach - north) - (height - 2 * FIT_PAD)),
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
The fit for `goal`; with threads, of the tilts that clip the least of the cards off the frame's top (on a narrow, tall page, leaning it back is what brings its top cards in), the lowest that gives the best zoom.
*/
const fitTo = (goal) => {
  if (state.threads.length === 0) {
    return fitOnce(goal, false);
  }
  const tries = d3
    .range(TUNING.pitch, TILT_CAP + 1, TILT_STEP)
    .map((pitch) => fitOnce({ ...goal, pitch }, true));
  const least = d3.min(tries, ({ spill }) => spill);
  const kept = tries.filter(({ spill }) => spill <= least + EPSILON);
  const best = d3.max(kept, ({ zoom }) => zoom);
  return kept.find(({ zoom }) => zoom >= best - EPSILON);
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
The whole document painted by hud-link's painter (`shoot`), or '' for a failed paint. The figure hides its contents while the painter clones the page, which it does before it first waits, so the picture holds no picture of itself; its frame stays, hatched, so the picture shows where the figure sits.
*/
const veil = (isPainting) => {
  const inside = root.querySelectorAll(':scope > :not(.chart-frame), :scope > .chart-frame > *');
  frame.classed('is-painting', isPainting);
  for (const child of inside) {
    child.style.visibility = isPainting ? 'hidden' : '';
  }
};
const paintPage = async () => {
  veil(true);
  const painted = link.shoot(
    { height: seen.height, left: -globalThis.scrollX, top: -globalThis.scrollY, width: seen.width },
    { scale: PAINT_SCALE * world.scale, window: globalThis },
  );
  veil(false);
  try {
    return await painted;
  } catch {
    return '';
  }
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
      : `${isSample ? 'sample' : 'live'} · ${state.threads.length} threads${lost ? ` · ${lost} anchor gone` : ''}`,
  );
  tools.selectAll('button[data-view]').attr('aria-pressed', (view) => String(view === state.view));
};

const refresh = () => {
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
  const views = tools.append('div').attr('class', 'chart-row').attr('role', 'group');
  views
    .selectAll('button')
    .data(['page', 'stack'])
    .join('button')
    .attr('class', 'chart-button')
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
    .attr('class', 'chart-button')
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
    .toArray();
  const [hit] = raycaster.intersectObjects(objects, true);
  const owner = hit?.object.userData.id ? hit.object : hit?.object.parent;
  return (
    hit && { hit, isCard: owner === hit.object, thread: entries.get(owner.userData.id).thread }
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
  const across = uv.x * SHEET_WIDTH;
  const down = (1 - uv.y) * SHEET_HEIGHT;
  const chip = CHIPS.find(({ box }) => {
    const [left, top, width, height] = box;
    return across >= left && across <= left + width && down >= top && down <= top + height;
  });
  return chip ? `chip ${chip.id}` : 'card';
};

const hitAt = (point) => {
  const target = targetAt(point);
  const { id, name } = target?.thread ?? {};
  return target
    ? { id, name, part: target.isCard ? partAt(target.hit) : 'coin' }
    : (pageAt(point) ?? { part: 'figure' });
};

/**
What hud attaches to a comment made over the figure: the canvas cannot be read as elements, so the figure says what it shows at the comment's point.
*/
const contextOf = ({ left, top }) => ({
  camera: {
    pan: pair(Math.round(state.panX), Math.round(state.panY)),
    tilt: Math.round(state.pitch),
    turn: Math.round(state.yaw),
    zoom: Number(state.zoom.toFixed(ZOOM_PLACES)),
  },
  figure: FIGURE,
  hit: hitAt(pair(left, top)),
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
Open a thread in hud's panel: the element's `selected`, whose event lights its card.
*/
const show = (thread) => {
  link.selected = thread.id;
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
    if (!event.target.matches('.stack-card, .stack-pin') || !['Enter', ' '].includes(event.key)) {
      return;
    }
    event.preventDefault();
    show(owners.get(event.target));
  });
d3.select(globalThis)
  .on('pointermove.stack', onMove)
  .on('pointerup.stack pointercancel.stack', onUp);

// ─── the live threads ────────────────────────────────────────────────────────────────────────────
const percentOf = (value, none) => (typeof value === 'number' ? value : none);

/**
A hud thread as the figure draws it: named and looked as hud-link names and draws its pin, at the point or box it is pinned to.
*/
const model = (thread) => {
  const label = hud.labelOf(link, thread);
  return {
    activity: thread.activity,
    anchor: {
      height: percentOf(thread.height, 0),
      selector: thread.context.selector,
      width: percentOf(thread.width, 0),
      ...pair(percentOf(thread.left, MIDDLE), percentOf(thread.top, MIDDLE)),
    },
    id: thread.id,
    label,
    look: hud.lookOf(thread),
    name: label === '✓' ? 'resolved' : `thread ${label}`,
    state: stateOf(thread),
    work: workOf(thread),
  };
};

/**
Draw the element's threads that name an element, as its pins show them (a resolved one only while `resolved` threads are shown), each whose element is gone given its place in the lane.
*/
const applyFrame = () => {
  const shown = link.threads
    .values()
    .filter(
      (thread) => hud.isContext(thread.context) && (link.resolved || thread.status !== 'resolved'),
    )
    .map((thread) => model(thread))
    .toArray();
  const gone = shown.filter(({ anchor }) => !ensure(anchor.selector));
  for (const [index, { anchor }] of gone.entries()) {
    lanes.set(anchor, index);
  }
  state.threads = shown;
  refit();
  refresh();
};

// ─── start ───────────────────────────────────────────────────────────────────────────────────────
toolbar();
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
link.addEventListener('selected', () => {
  choose(link.selected);
});
link.addEventListener('threads', applyFrame);
link.addEventListener('resolved', applyFrame);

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
  applyFrame();
  await drawPicture();
};
const settle = () => {
  clearTimeout(seen.timer);
  seen.timer = setTimeout(resurvey, DEBOUNCE);
};
const growth = new globalThis.ResizeObserver(settle);
growth.observe(globalThis.document.body);
settle();
applyFrame();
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
