// hud's threads over their pins, in three.js: the page is a textured plane in the world, each pin a coin on it casting a soft
// shadow, each thread a card floating flat over its pin. The machine is docs/data/hud-thread.json, the same data the thread
// figure runs. WebGL draws the page, coins, halo, stems, boxes and each card's slab; the cards themselves stay real elements
// (CSS3DRenderer, one camera for both) so their text is crisp and hud can pin comments on them. The threads come from the
// page's own hud server, the page's picture from its hud (`hud:paint`); a click asks hud to show a thread (`hud:show`), hud's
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
  TextureLoader,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { CSS3DObject, CSS3DRenderer } from 'three/addons/renderers/CSS3DRenderer.js';
import { TURNS, chain, d3, load, machine, mount, refill } from './library.js';

const root = globalThis.document.querySelector('#thread-stack');
const data = await load('hud-thread.json');
const { byId } = machine(data);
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
const SHEET_WIDTH = 252;
const HEAD = ['thread', 'anchor', 'state', 'whose move'];
const EMPTY = 'no threads yet — press c, then pick an element to add one';
const MOTION = globalThis.matchMedia('(prefers-reduced-motion: reduce)');
const FIGURE = 'threads-on-the-page';

/**
The threads of the hud server serving this page, when there is one: GitHub Pages and a plain file server answer nothing JSON.
*/
const probe = async () => {
  try {
    const response = await fetch('/__hud/threads');
    return await response.json();
  } catch {
    return false;
  }
};
const seed = await probe();
const isLive = Array.isArray(seed);
const live = { threads: isLive ? seed : [] };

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
const RETRY = 1000;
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
const LIFT = 24;
const ORBIT_RATE = 0.4;
const SHEET_LIFT = 50;
const SHEET_STEP = 36;
const SLOP = 4;
const STACK_BASE = 20;
const STACK_STEP = 60;
const WHEEL_RATE = 0.0015;
// the pins and boxes float this far over the page plane, so the plane never hides them
const BOX_RAISE = 1;
const PIN_RAISE = 10;
// a coin is 4px thick, a card's edge 2px; the card's slab is inset so its corners hide under the card's own
const COIN_THICK = 4;
const CARD_THICK = 2;
const SLAB_INSET = 4;
const COIN_RADIUS = 12;
// the scene is fitted to its content with this much room round it, and is never taller than a third of the viewport
const FIT_PAD = 24;
const VIEWPORT_SHARE = 0.33;
const heightMax = () => globalThis.innerHeight * VIEWPORT_SHARE;
const GAP = 6;
// the lane of threads whose anchor is gone: the page's right margin, a card's room apiece
const LANE_GAP = 24;
const SHEET_PAD = 12;
const INNER_WIDTH = SHEET_WIDTH - 2 * SHEET_PAD;
const GONE = ' · anchor gone';

// ─── a card's head: the thread's name over its anchor; its comments are in hud's panel ───────────
const LINE_CHARS = 34;
const LINE_HEIGHT = 15;
const HEAD_HEIGHT = 2 * LINE_HEIGHT + GAP;

// ─── a card's machine: nested boxes, the state lit ───────────────────────────────────────────────
// the compound states hold their children as chips; the plain ones are chips of their own, in a row under them
const CHIP_HEIGHT = 18;
const CHIP_CHAR = 6;
const CHIP_TEXT_PAD = 8;
const CHIP_GAP = 4;
// the status chip's spinner: its radius and its inset from the chip's left edge
const SPIN_RADIUS = 4;
const SPIN_INSET = 5;
const SPIN_ROOM = 2 * (SPIN_INSET + 2 * SPIN_RADIUS);
const GROUP_LABEL = 14;
const GROUP_PAD = 6;
const GROUP_HEIGHT = GROUP_LABEL + CHIP_HEIGHT + GROUP_PAD;
const MACHINE_HEIGHT = GROUP_HEIGHT + GAP + CHIP_HEIGHT;
const STATUS = 'open.status';
const [GROUPS, SOLOS] = [true, false].map((isGroup) =>
  TURNS.map(([id]) => id).filter((id) => Boolean(byId.get(id).initial) === isGroup),
);
const GROUP_WIDTH = (INNER_WIDTH - (GROUPS.length - 1) * GAP) / GROUPS.length;
const chipWidth = (label) => label.length * CHIP_CHAR + CHIP_TEXT_PAD;

/**
A compound state's children, the one a thread enters first leading.
*/
const kidsOf = (id) => {
  const { initial } = byId.get(id);
  return [
    initial,
    ...data.nodes
      .filter((node) => node.id.startsWith(`${id}.`) && node.id !== initial)
      .map(({ id: kid }) => kid),
  ];
};

/**
A chip of state `id` at `across`, `down`.
*/
const chipAt = (id, [across, down], width = chipWidth(byId.get(id).label)) => ({
  across,
  down,
  height: CHIP_HEIGHT,
  id,
  kind: 'chip',
  label: byId.get(id).label,
  line: CHIP_HEIGHT,
  width,
});

/**
A compound state's box and its chips, left to right.
*/
const groupParts = (id, index) => {
  const left = index * (GROUP_WIDTH + GAP);
  let across = left + GROUP_PAD;
  const chips = kidsOf(id).map((kid) => {
    const part = chipAt(kid, [across, GROUP_LABEL]);
    across += part.width + CHIP_GAP;
    return part;
  });
  return [
    {
      across: left,
      down: 0,
      height: GROUP_HEIGHT,
      id,
      kind: 'group',
      label: byId.get(id).label,
      line: GROUP_LABEL,
      width: GROUP_WIDTH,
    },
    ...chips,
  ];
};

/**
The plain states in a row; the status chip takes the room the others leave, for its activity.
*/
const soloParts = () => {
  const others = SOLOS.filter((id) => id !== STATUS);
  const room =
    INNER_WIDTH -
    others.length * GAP -
    others.reduce((sum, id) => sum + chipWidth(byId.get(id).label), 0);
  let across = 0;
  return SOLOS.map((id) => {
    const part = chipAt(id, [across, GROUP_HEIGHT + GAP], id === STATUS ? room : undefined);
    across += part.width + GAP;
    return part;
  });
};
const MACHINE = [...GROUPS.flatMap((id, index) => groupParts(id, index)), ...soloParts()];

// every card is the same height: padding, the head, the machine
const SHEET_HEIGHT = 2 * SHEET_PAD + HEAD_HEIGHT + MACHINE_HEIGHT;
const LANE_STEP = SHEET_HEIGHT + 2 * GAP;

const stateOf = (thread) =>
  thread.state === 'open.status' ? `agent · ${thread.activity ?? 'on it'}…` : thread.state;

/**
A line cut to LINE_CHARS, ending in an ellipsis when it was longer.
*/
const clip = (text) => (text.length > LINE_CHARS ? `${text.slice(0, LINE_CHARS - 1)}…` : text);

/**
A card's head rows, each with its top: the name, the anchor's selector.
*/
const layout = (thread) => ({
  height: SHEET_HEIGHT,
  rows: [
    { kind: 'name', text: thread.name, top: SHEET_PAD },
    { kind: 'anchor', text: clip(thread.anchor.selector), top: SHEET_PAD + LINE_HEIGHT },
  ],
});

const state = {
  height: heightMax(),
  left: 0,
  mix: 0,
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

/**
A card's height over the page plane: over its pin on the page, stepped up the stack in the stack.
*/
const liftOf = (thread) => {
  const index = state.threads.indexOf(thread);
  const high = SHEET_LIFT + index * SHEET_STEP;
  const stacked = (state.threads.length - index) * STACK_STEP + STACK_BASE;
  return blend(high, stacked) + Number(isOn(thread)) * LIFT;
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

// ─── the scene: one graph, drawn twice (WebGL for the solids, CSS for the cards) ─────────────────
const PIXEL_MAX = 2;
const COIN_SEGMENTS = 48;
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

const gl = new WebGLRenderer({ alpha: true, antialias: true });
const css = new CSS3DRenderer();
const stage = new Scene();
const pivot = new Group();
const space = new Group();
const camera = new PerspectiveCamera();
stage.add(camera, pivot);
pivot.add(space);
gl.shadowMap.enabled = true;
gl.shadowMap.type = PCFShadowMap;
gl.setPixelRatio(Math.min(globalThis.devicePixelRatio, PIXEL_MAX));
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
space.add(sheet, shade, rim, halo);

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

const makeCard = () => {
  const node = d3
    .create('div')
    .attr('class', 'stack-card')
    .attr('role', 'button')
    .attr('tabindex', 0)
    .style('height', `${SHEET_HEIGHT}px`)
    .style('width', `${SHEET_WIDTH}px`);
  node
    .append('div')
    .attr('class', 'stack-machine')
    .style('left', `${SHEET_PAD}px`)
    .style('top', `${SHEET_PAD + HEAD_HEIGHT}px`);
  return new CSS3DObject(node.node());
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
  const slab = new Mesh(slabGeometry, mats.slab);
  slab.castShadow = true;
  slab.scale.set(SHEET_WIDTH - SLAB_INSET, SHEET_HEIGHT - SLAB_INSET, CARD_THICK);
  return slab;
};

const spawn = () => {
  const entry = {
    box: makeBox(),
    card: makeCard(),
    coin: makeCoin(),
    look: '',
    pin: makePin(),
    slab: makeSlab(),
    stem: makeStem(),
    thread: undefined,
  };
  space.add(entry.box, entry.card, entry.coin.group, entry.pin, entry.slab, entry.stem);
  return entry;
};

const retire = ({ box, card, coin, pin, slab, stem }) => {
  space.remove(box, card, coin.group, pin, slab, stem);
  box.getObjectByName('edge').geometry.dispose();
  stem.geometry.dispose();
  coin.map.dispose();
  coin.body.material.dispose();
  coin.face.material.dispose();
};

// ─── drawing ─────────────────────────────────────────────────────────────────────────────────────
/**
Whether the thread's state is in the part: a chip is its state, a group any state inside it.
*/
const isLit = (thread, part) =>
  part.kind === 'chip' ? thread.state === part.id : chain(thread.state).includes(part.id);

/**
Whether the part is the status chip while the thread is in that state, spinner and all.
*/
const isBusy = (thread, part) => part.id === STATUS && thread.state === STATUS;

const buildPart = (node) => {
  node.append('span').attr('class', 'stack-label');
  node.append('span').attr('class', 'stack-spin');
};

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

/**
A part's tooltip: the full activity while it is busy, else its label.
*/
const partTitle = (thread, part) =>
  isBusy(thread, part) ? (thread.activity ?? 'on it') : part.label;

/**
Every px style a part carries, from its box.
*/
const partBox = (part) => ({
  height: `${part.height}px`,
  left: `${part.across}px`,
  'line-height': `${part.line}px`,
  top: `${part.down}px`,
  width: `${part.width}px`,
});

/**
The machine's boxes, the thread's state lit.
*/
const fillMachine = (node, thread) => {
  const parts = node
    .select('.stack-machine')
    .selectAll('div')
    .data(MACHINE)
    .join((added) => added.append('div').call(buildPart))
    .attr('class', (part) => `stack-part is-${part.kind}`)
    .attr('title', (part) => partTitle(thread, part))
    .classed('is-on', (part) => isLit(thread, part))
    .each((part, index, nodes) => {
      const styles = Object.entries(partBox(part));
      for (const [name, value] of styles) {
        nodes[index].style.setProperty(name, value);
      }
    });
  parts.select('.stack-label').text((part) => partText(thread, part));
  parts.select('.stack-spin').classed('is-busy', (part) => isBusy(thread, part));
};

/**
The card's head over its machine; the scene stands it where its position puts it.
*/
const fillCard = (node, thread) => {
  node
    .classed('is-orphan', hasLane(thread.anchor))
    .classed('is-selected', isOn(thread))
    .attr('aria-label', `${thread.name} on ${thread.anchor.selector}: ${stateOf(thread)}`);
  node
    .selectAll('.stack-row')
    .data(thread.rows.filter((row) => row.text))
    .join('span')
    .attr('class', (row) => `stack-row stack-${row.kind}`)
    .style('top', (row) => `${row.top}px`)
    .text((row) => row.text);
  fillMachine(node, thread);
};

const FACES = new Map([
  ['open', ['accent', 'accent-fg']],
  ['orphan', ['bg', 'accent']],
  ['resolved', ['surface', 'fg-muted']],
]);

/**
The coin's outline when it is not an open one: dashed for an orphan, a hairline for a resolved one.
*/
const outline = (context, kind) => {
  if (kind === 'open') {
    return;
  }
  context.strokeStyle = tone(kind === 'orphan' ? 'accent' : 'border-strong').css;
  context.lineWidth = FACE_RING;
  context.setLineDash(kind === 'orphan' ? FACE_DASH : []);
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

const paintCoin = ({ coin, look }, thread) => {
  const kind = kindOf(thread);
  const next = `${kind}|${labelOf(thread)}|${state.theme}`;
  if (next === look) {
    return look;
  }
  drawFace(coin.canvas.getContext('2d'), kind, labelOf(thread));
  coin.map.needsUpdate = true;
  coin.body.material.color.copy(tone(kind === 'open' ? 'accent' : 'border-strong').color);
  if (kind === 'open') {
    coin.body.material.color.multiplyScalar(RIM_SHADE);
  }
  return next;
};

/**
A box thread's dashed rectangle on the page plane.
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
A thread's content: the card's head and machine, the coin's face, the pin's name, the box.
*/
const fill = (entry, thread) => {
  Object.assign(entry, { thread });
  const { across, down } = pinOf(thread.anchor);
  fillCard(d3.select(entry.card.element), thread);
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
  halo.visible = Boolean(entry);
  if (!entry) {
    return;
  }
  const { across, down } = pinOf(entry.thread.anchor);
  halo.position.set(...spot(across, down, HALO_RAISE));
};

/**
Every entry stood where the model puts it; none drawn when its thread is deleted.
*/
const placeAll = () => {
  for (const entry of entries.values()) {
    placeCoin(entry, entry.thread);
    placeCard(entry, entry.thread);
    for (const part of [entry.card, entry.coin.group, entry.pin, entry.slab, entry.stem]) {
      part.visible = entry.thread.state !== 'deleted';
    }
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
  const { height, left, pitch, top, width, yaw, zoom } = state;
  camera.fov = MathUtils.radToDeg(DOUBLE * Math.atan((height * HALF) / (zoom * distance)));
  Object.assign(camera, {
    aspect: width / height || 1,
    far: distance * FAR,
    near: distance * NEAR,
  });
  camera.position.set(0, 0, distance);
  camera.updateProjectionMatrix();
  pivot.position.set(left / zoom, -top / zoom, 0);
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
The screen box of the page alone, about the scene's centre: the camera centres the page, the threads float where they fall.
*/
const hullOf = () => {
  const points = rectangle(page.width, page.height).map((corner) => {
    const [across, down] = corner.applyMatrix4(space.matrixWorld).project(camera).toArray();
    return [across * state.width * HALF, -down * state.height * HALF];
  });
  const [west, east] = d3.extent(points, ([across]) => across);
  const [north, south] = d3.extent(points, ([, down]) => down);
  return { east, north, south, west };
};

/**
The zoom, offsets and height that fill the frame with the scene as `goal` (mix, pitch, yaw) draws it. The camera moves with the zoom, so the hull is its size at zoom 1 times the zoom.
*/
const fitTo = (goal) => {
  const before = { ...state };
  Object.assign(state, goal, { left: 0, top: 0, zoom: 1 });
  aim();
  const { east, north, south, west } = hullOf();
  Object.assign(state, before);
  aim();
  // the page's top edge stays in view; a page taller than the frame runs off its bottom
  const zoom = clamp(
    Math.min(TUNING.zoom, (state.width - 2 * FIT_PAD) / (east - west)),
    TUNING.zoomMin,
    TUNING.zoomMax,
  );
  const height = Math.min(heightMax(), zoom * (south - north) + 2 * FIT_PAD);
  return {
    height,
    left: (-zoom * (west + east)) / 2,
    top: FIT_PAD - height / 2 - zoom * north,
    zoom,
  };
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
  const host = globalThis.document.querySelector('hud');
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
  drawTools();
  refill(root, HEAD, tableRows());
  sync();
  restage();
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
      const mix = Number(view === 'stack');
      tween({ mix, ...fitTo({ mix, pitch: state.pitch, yaw: state.yaw }) });
      drawTools();
    });
  tools
    .append('button')
    .attr('class', 'sim-button')
    .attr('type', 'button')
    .text('reset view')
    .on('click', () => {
      state.touched = false;
      const goal = { mix: state.mix, pitch: TUNING.pitch, yaw: TUNING.yaw };
      tween({ ...goal, ...fitTo(goal) });
    });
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
The thread whose coin is under the point, when one is.
*/
const coinAt = (point) => {
  aimAt(point);
  const groups = entries
    .values()
    .filter(({ coin }) => coin.group.visible)
    .map(({ coin }) => coin.group)
    .toArray();
  const [hit] = raycaster.intersectObjects(groups, true);
  return hit && entries.get(hit.object.parent.userData.name).thread;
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
The card (and its chip) under the point, as a hit.
*/
const cardAt = (point) => {
  const stack = globalThis.document.elementsFromPoint(point.x, point.y);
  const card = stack.find((node) => node.matches('.stack-card'));
  const chip = stack.find((node) => node.matches('.stack-part.is-chip'));
  const thread = card && owners.get(card);
  return (
    thread && { id: thread.id, name: thread.name, part: chip ? `chip ${chip.textContent}` : 'card' }
  );
};

const hitAt = (point) => {
  const card = cardAt(point);
  const coin = coinAt(point);
  return (
    card ??
    (coin && { id: coin.id, name: coin.name, part: 'coin' }) ??
    pageAt(point) ?? { part: 'figure' }
  );
};

/**
What hud attaches to a comment made over the figure: the canvas cannot be read as elements, so the figure says what it shows.
*/
const contextOf = (point) => ({
  camera: {
    tilt: Math.round(state.pitch),
    turn: Math.round(state.yaw),
    zoom: Number(state.zoom.toFixed(ZOOM_PLACES)),
  },
  figure: FIGURE,
  hit: hitAt(point),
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

/**
One pointer turns the page once it has gone past the slop, and two pinch it.
*/
const orbit = (before, after) => {
  drag.travel += Math.abs(after.left - before.left) + Math.abs(after.top - before.top);
  drag.moved ||= drag.travel > SLOP;
  if (drag.moved) {
    spin((before.left - after.left) * ORBIT_RATE, (after.top - before.top) * ORBIT_RATE);
  }
};

const onMove = (event) => {
  const before = pointers.get(event.pointerId);
  if (!before) {
    return;
  }
  const after = { left: event.clientX, top: event.clientY };
  const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
  pointers.set(event.pointerId, after);
  if (other) {
    zoomBy(gap(after, other) / (gap(before, other) || 1));
  } else {
    orbit(before, after);
  }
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
    .querySelector('hud')
    ?.dispatchEvent(new CustomEvent('hud:show', { detail: { id: thread.id } }));
};

/**
The thread a click lands on: a card or a pin's button by element, a coin by ray.
*/
const threadAt = (event) =>
  owners.get(event.target.closest('.stack-card, .stack-pin')) ??
  (event.target === gl.domElement || event.target === scene.node()
    ? coinAt(pair(event.clientX, event.clientY))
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
A server thread as the figure draws it, its card laid out.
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
The figure's threads for the server's, each whose anchor is gone given its place in the lane.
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
Draw the server's threads for this page, as hud's filter shows them.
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

const connect = () => {
  const scheme = globalThis.location.protocol === 'https:' ? 'wss' : 'ws';
  const socket = new WebSocket(`${scheme}://${globalThis.location.host}/__hud/ws`);
  socket.addEventListener('message', ({ data: text }) => {
    const received = JSON.parse(text);
    if (Array.isArray(received)) {
      applyFrame(received);
    }
  });
  socket.addEventListener('close', () => {
    setTimeout(connect, RETRY);
  });
};

// ─── start ───────────────────────────────────────────────────────────────────────────────────────
toolbar();
globalThis.document.addEventListener('hud:select', ({ detail }) => {
  state.selected = detail.id;
  refresh();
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
if (isLive) {
  applyFrame(live.threads);
  connect();
  globalThis.document.addEventListener('hud:view', ({ detail }) => {
    filter.resolved = detail.resolved;
    applyFrame(live.threads);
  });
}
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
