// hud's outer layer as built: three places, the machines in each and the messages that cross between them, drawn from
// docs/data/hud-machines.json, which a test pins to machines.ts, link.ts and serve.ts. Hovering or focusing a machine
// or a crossing lights it and what it touches.
import { d3, hover, load, mount } from './library.js';

const data = await load('hud-machines.json');
const { layout } = data;
const { axis, lineHeight } = layout;
const root = globalThis.document.querySelector('#hud-machines');
const BY = { agent: 'agent move', owner: 'your move', server: 'server broadcast' };
const machines = new Map(data.machines.map((machine) => [machine.id, machine]));

const bottomOf = (box) => box.top + box.height;

/**
The leaf state ids as rows: a parent path and the names under it.
*/
const groups = (ids) =>
  Object.entries(
    Object.groupBy(ids, (id) => (id.includes('.') ? id.slice(0, id.lastIndexOf('.')) : '')),
  ).map(([name, list]) => ({ name, states: list.map((id) => id.slice(id.lastIndexOf('.') + 1)) }));

/**
One row's chips from `top`, wrapping to a new line past the box's edge; returns them and the top of the line they end on.
*/
const flow = (row, geometry, cursor) => {
  const chips = [];
  for (const text of row.states) {
    const width = text.length * layout.charWidth + layout.chipPad;
    const isWrapped = cursor.left + width > geometry.boxWidth - layout.inset;
    cursor.top += isWrapped ? layout.pitch : 0;
    cursor.left = isWrapped ? geometry.start : cursor.left;
    chips.push({ left: cursor.left, link: row.name === 'link', text, top: cursor.top, width });
    cursor.left += width + layout.chipGap;
  }
  return chips;
};

/**
The rows' name labels and chips in a box `boxWidth` wide, and the top below them.
*/
const layRows = (rows, boxWidth) => {
  const named = Math.max(0, ...rows.map(({ name }) => name.length));
  const start = layout.inset + (named > 0 ? named * layout.charWidth + layout.inset : 0);
  const cursor = { left: start, top: layout.titleHeight };
  const chips = [];
  const names = [];
  for (const row of rows) {
    cursor.left = start;
    names.push({ name: row.name === '' && named > 0 ? 'root' : row.name, top: cursor.top });
    chips.push(...flow(row, { boxWidth, start }, cursor));
    cursor.top += layout.pitch;
  }
  return { chips, names, top: cursor.top };
};

/**
Where a machine's chips sit in a box `boxWidth` wide, and how tall the box is.
*/
const plan = (machine, boxWidth) => {
  const rows = machine.regions ?? groups(machine.states ?? []);
  const laid = layRows(rows, boxWidth);
  const lines = (machine.lines ?? []).map((text, index) => ({
    text,
    top: laid.top + index * lineHeight,
  }));
  const ends = laid.top + lines.length * lineHeight;
  const trail = rows.length + lines.length > 0 ? layout.trail : 0;
  return { chips: laid.chips, height: ends + trail, lines, names: laid.names };
};

const boxes = new Map();
const lanes = [];

/**
Put machine `id` in its column at `top`, `height` tall unless it sizes itself.
*/
const place = (id, top, height) => {
  const machine = machines.get(id);
  const column = layout.columns[machine.column];
  const shape = plan(machine, column.width);
  const box = { ...shape, ...column, height: height ?? shape.height, id, top };
  boxes.set(id, box);
  return box;
};

/**
A lane's band from `top` to `bottom`; returns the bottom.
*/
const band = (index, top, bottom) => {
  lanes.push({ ...data.places[index], height: bottom - top, top });
  return bottom;
};

const tallest = (ids) =>
  Math.max(
    ...ids.map(
      (id) => plan(machines.get(id), layout.columns[machines.get(id).column].width).height,
    ),
  );

const tabLane = () => {
  const below = bottomOf(place('page', axis + layout.pageInset)) + layout.pageGap;
  const layer = place('layer', below);
  const draft = place('draft', below);
  const socket = place('socket', bottomOf(draft) + layout.stackGap);
  const local = place('thread-local', bottomOf(layer) + layout.localGap);
  return band(0, axis, Math.max(bottomOf(local), bottomOf(socket)) + layout.lanePad);
};

const serverLane = (top) => {
  const inset = top + layout.boxInset;
  const tall = tallest(['store', 'thread']);
  place('store', inset, tall);
  place('thread', inset, tall);
  return band(1, top, inset + tall + layout.lanePad);
};

const agentLane = (top) =>
  band(2, top, bottomOf(place('agent', top + layout.boxInset)) + layout.lanePad);

const serverTop = tabLane() + layout.laneGap;
const agentTop = serverLane(serverTop) + layout.agentGap;
const height = agentLane(agentTop) + layout.tail;

/**
A crossing's route: a vertical line from the edge of its first machine that faces the second, and where its label starts.
*/
const routeOf = (crossing) => {
  const from = boxes.get(crossing.from);
  const to = boxes.get(crossing.to);
  const isDown = from.top < to.top;
  const start = isDown ? bottomOf(from) : from.top;
  const end = isDown ? to.top : bottomOf(to);
  return {
    labelTop: Math.min(start, end) + crossing.label.dy,
    points: [
      [crossing.at, start],
      [crossing.at, end],
    ],
  };
};

const alsoOf = (crossing) =>
  crossing.also ? [`${crossing.also.prefix}${crossing.also.moves.join(' · ')}`] : [];

/**
A crossing's words wrapped to lines of at most `wrap` characters, the prefix leading the first.
*/
const wrapped = (crossing) => {
  const words = crossing.moves.map((move, index) =>
    index === 0 ? `${crossing.prefix ?? ''}${move}` : move,
  );
  const lines = [];
  for (const word of words) {
    const last = lines.at(-1);
    const joined = last === undefined ? word : `${last} · ${word}`;
    if (last !== undefined && joined.length > crossing.label.wrap) {
      lines.push(word);
    } else {
      lines[Math.max(lines.length - 1, 0)] = joined;
    }
  }
  return [...lines, ...alsoOf(crossing)];
};

const crossings = data.crossings.map((crossing) => ({
  ...crossing,
  ...routeOf(crossing),
  lines: wrapped(crossing),
}));

const touching = (id) =>
  new Set(
    crossings
      .filter(({ from, to }) => from === id || to === id)
      .flatMap(({ from, id: own, to }) => [own, from, to]),
  );
const movesOf = (crossing) => `${crossing.prefix ?? ''}${crossing.moves.join(' · ')}`;
const titleOf = (machine) =>
  [machine.label, machine.note, machine.activeWhen && `active when ${machine.activeWhen}`]
    .filter(Boolean)
    .join(' · ');
const statesOf = (machine) =>
  machine.regions
    ? machine.regions.map(({ name, states }) => `${name}: ${states.join(' ')}`)
    : (machine.states ?? []);

const { frame, hide, show } = mount(root, {
  head: ['from', 'to', 'by', 'moves'],
  legend: [{ dash: '4 3', label: BY.owner }, { label: BY.agent }, { label: BY.server }],
  rows: data.crossings.map((crossing) => [
    crossing.from,
    crossing.to,
    BY[crossing.by],
    `${movesOf(crossing)}${crossing.also ? `; ${crossing.also.prefix}${crossing.also.moves.join(' · ')}` : ''}`,
  ]),
});
frame.classed('mc-frame', true);

const svg = frame
  .append('svg')
  .attr(
    'aria-label',
    "hud's outer layer: the tab, the server and the agent, their machines and the messages that cross between them",
  )
  .attr('class', 'mc')
  .attr('role', 'img')
  .attr('viewBox', `0 ${axis} ${layout.width} ${height - axis}`);
svg
  .append('defs')
  .append('marker')
  .attr('id', 'mc-head')
  .attr('markerHeight', layout.arrow.height)
  .attr('markerUnits', 'userSpaceOnUse')
  .attr('markerWidth', layout.arrow.width)
  .attr('orient', 'auto')
  .attr('refX', layout.arrow.refX)
  .attr('refY', layout.arrow.refY)
  .append('path')
  .attr('class', 'mc-tip')
  .attr('d', `M0,0 L${layout.arrow.width},${layout.arrow.refY} L0,${layout.arrow.height} z`);

const bands = svg.append('g').attr('aria-hidden', 'true').selectAll('g').data(lanes).join('g');
bands
  .append('rect')
  .attr('class', 'mc-lane')
  .attr('height', (lane) => lane.height)
  .attr('rx', layout.laneRadius)
  .attr('width', layout.laneWidth)
  .attr('x', layout.laneLeft)
  .attr('y', (lane) => lane.top);
bands
  .append('text')
  .attr('class', 'mc-h')
  .attr('x', layout.laneLabelLeft)
  .attr('y', (lane) => lane.top + layout.laneLabelTop)
  .text((lane) => lane.label);

const [first, second] = data.same.map((id) => boxes.get(id));
const joined = svg.append('g').attr('aria-hidden', 'true');
joined
  .append('path')
  .attr('class', 'mc-same')
  .attr(
    'd',
    `M${first.left + first.width},${first.top + first.height / 2} H${second.left - layout.sameInset} V${second.top + second.height / 2} H${second.left}`,
  );
joined
  .append('text')
  .attr('class', 'mc-l')
  .attr('text-anchor', 'end')
  .attr('x', second.left - layout.sameLabelInset)
  .attr('y', second.top - layout.sameLabelRaise)
  .text('same machine');

const nodes = svg
  .append('g')
  .selectAll('g')
  .data(data.machines)
  .join('g')
  .attr(
    'aria-label',
    (machine) =>
      `${titleOf(machine)}: ${[...statesOf(machine), ...(machine.lines ?? [])].join(', ')}`,
  )
  .attr('class', 'mc-node')
  .attr('role', 'group')
  .attr('tabindex', 0)
  .attr(
    'transform',
    (machine) => `translate(${boxes.get(machine.id).left},${boxes.get(machine.id).top})`,
  );
nodes
  .append('rect')
  .attr('class', 'mc-box')
  .attr('height', (machine) => boxes.get(machine.id).height)
  .attr('rx', layout.radius)
  .attr('width', (machine) => boxes.get(machine.id).width);
nodes
  .append('text')
  .attr('class', 'mc-t')
  .attr('x', layout.inset)
  .attr('y', layout.titleBase)
  .text(titleOf);

/**
A machine's row names, state chips and note lines inside its box.
*/
const fill = (machine, group) => {
  const { chips, lines, names } = boxes.get(machine.id);
  group
    .selectAll('text.mc-name')
    .data(names)
    .join('text')
    .attr('class', 'mc-name')
    .attr('x', layout.inset)
    .attr('y', (row) => row.top + layout.chipBase)
    .text((row) => row.name);
  const chip = group
    .selectAll('g.mc-chip')
    .data(chips)
    .join('g')
    .attr('class', (item) => `mc-chip${item.link ? ' is-link' : ''}`);
  chip
    .append('rect')
    .attr('height', layout.chipHeight)
    .attr('rx', layout.chipRadius)
    .attr('width', (item) => item.width)
    .attr('x', (item) => item.left)
    .attr('y', (item) => item.top);
  chip
    .append('text')
    .attr('x', (item) => item.left + layout.chipPad / 2)
    .attr('y', (item) => item.top + layout.chipBase)
    .text((item) => item.text);
  group
    .selectAll('text.mc-m')
    .data(lines)
    .join('text')
    .attr('class', 'mc-m')
    .attr('x', layout.inset)
    .attr('y', (item) => item.top + layout.lineBase)
    .text((item) => item.text);
};
nodes.each((machine, index, list) => {
  fill(machine, d3.select(list[index]));
});

const paths = svg
  .append('g')
  .selectAll('g')
  .data(crossings)
  .join('g')
  .attr(
    'aria-label',
    (crossing) =>
      `${crossing.from} to ${crossing.to}, ${BY[crossing.by]}: ${crossing.lines.join(', ')}`,
  )
  .attr('class', (crossing) => `mc-node mc-cross is-${crossing.by}`)
  .attr('role', 'group')
  .attr('tabindex', 0);
const line = (points) => `M${points.map((point) => point.join(',')).join(' L')}`;
paths
  .append('path')
  .attr('class', 'mc-hit')
  .attr('d', (crossing) => line(crossing.points));
paths
  .append('path')
  .attr('class', 'mc-arrow')
  .attr('d', (crossing) => line(crossing.points))
  .attr('marker-end', 'url(#mc-head)');
paths.each((crossing, index, list) => {
  d3.select(list[index])
    .selectAll('text')
    .data(crossing.lines)
    .join('text')
    .attr('class', 'mc-l')
    .attr('text-anchor', crossing.label.anchor)
    .attr('x', crossing.label.left)
    .attr(
      'y',
      (_text, row) => crossing.labelTop + (row - (crossing.lines.length - 1) / 2) * lineHeight,
    )
    .text((text) => text);
});

const light = (ids = new Set()) => {
  svg.classed('is-focus', ids.size > 0);
  nodes.classed('is-lit', (machine) => ids.has(machine.id));
  paths.classed('is-lit', (crossing) => ids.has(crossing.id));
};
const clear = () => {
  light();
  hide();
};

hover(
  nodes,
  (event, machine) => {
    const twins = data.same.includes(machine.id) ? data.same : [];
    light(new Set([...touching(machine.id), ...twins]));
    const states = statesOf(machine);
    show(event.currentTarget, titleOf(machine), [
      ['place', data.places.find(({ id }) => id === machine.place).label],
      ...(machine.activeWhen ? [['active when', machine.activeWhen]] : []),
      ...(states.length > 0 ? [['states', states.join(' · ')]] : []),
      ...(machine.lines ?? []).map((text) => ['note', text]),
    ]);
  },
  clear,
);
hover(
  paths,
  (event, crossing) => {
    light(new Set([crossing.id, crossing.from, crossing.to]));
    show(event.currentTarget, `${crossing.from} → ${crossing.to}`, [
      ['by', BY[crossing.by]],
      ['carries', movesOf(crossing)],
      ['what', crossing.detail],
    ]);
  },
  clear,
);
