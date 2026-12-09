import { turns, works } from '@jlg/hud-link/thread';
import { expect, test } from 'bun:test';
import type { AnyStateNode } from 'xstate';
import { configOf } from './chart.js';
import { draft, layer, socket } from './machines.js';

type Machine = { id: string; regions?: { name: string; states: string[] }[]; states?: string[] };
type Crossing = {
  also?: { moves: string[] };
  from: string;
  id: string;
  moves: string[];
  to: string;
};
type Figure = { crossings: Crossing[]; machines: Machine[]; same: string[] };

const EMPTY: Figure = { crossings: [], machines: [], same: [] };
const isFigure = (value: unknown): value is Figure =>
  typeof value === 'object' && value !== null && 'crossings' in value && 'machines' in value;
const drawn = async (): Promise<Figure> => {
  const raw: unknown = await Bun.file(
    `${import.meta.dir}/../../../docs/data/hud-machines.json`,
  ).json();
  return [raw].find((value) => isFigure(value)) ?? EMPTY;
};
const source = async (name: string): Promise<string> => {
  const text = await Bun.file(`${import.meta.dir}/${name}`).text();
  return text;
};
const apart = (list: string[], gone: string[]): string[] =>
  list.filter((move) => !gone.includes(move));
// every `group` capture of `pattern` in `text`
const found = (text: string, pattern: RegExp, group: string): string[] =>
  text
    .matchAll(pattern)
    .map((hit) => hit.groups?.[group] ?? '')
    .toArray();
const sorted = (items: string[]): string[] =>
  items.toSorted((left, right) => left.localeCompare(right));
const below = (node: AnyStateNode): AnyStateNode[] =>
  Object.values(node.states).flatMap((child) => [child, below(child)].flat());
const leaves = (node: AnyStateNode): string[] =>
  below(node)
    .filter((state) => Object.keys(state.states).length === 0)
    .map((state) => state.path.join('.'));
const words = (text: string): string[] => found(text, /'(?<word>\w+)'/gu, 'word');

test('the machines figure draws the states and regions of the real machines', async () => {
  const { machines } = await drawn();
  const by = (id: string): Machine => machines.find((machine) => machine.id === id) ?? { id };
  expect(by('layer').regions).toEqual(
    Object.entries(layer.root.states).map(([name, node]) => ({
      name,
      states: Object.keys(node.states),
    })),
  );
  for (const [id, machine] of [
    ['draft', draft],
    ['socket', socket],
  ] as const) {
    expect(sorted(by(id).states ?? [])).toEqual(sorted(leaves(machine.root)));
  }
  // the thread machine is hud-link's table: the turn's states, a row a group, and the work region beside them
  for (const id of ['thread', 'thread-local']) {
    const regions = by(id).regions ?? [];
    const turn = regions
      .filter(({ name }) => name !== 'work')
      .flatMap(({ name, states }) =>
        states.map((state) => (name === '' ? state : `${name} · ${state}`)),
      );
    expect(sorted(turn)).toEqual(sorted(Object.keys(turns)));
    expect(regions.at(-1)).toEqual({ name: 'work', states: Object.keys(works) });
  }
});

test('every crossing joins two drawn machines', async () => {
  const { crossings, machines, same } = await drawn();
  const ids = machines.map(({ id }) => id);
  for (const { from, to } of crossings) {
    expect(ids).toContain(from);
    expect(ids).toContain(to);
  }
  expect(same.every((id) => ids.includes(id))).toBe(true);
});

test('the crossings carry the moves the code makes', async () => {
  const { crossings } = await drawn();
  const moves = (id: string): string[] => crossings.find((item) => item.id === id)?.moves ?? [];
  const link = await source('link.ts');
  const serve = await source('serve.ts');
  const mount = await source('mount.ts');
  const list = found(mount, /const moves = \[(?<list>.*?)\] as const/gsu, 'list').join(' ');
  const names = words(list);
  const routes = found(serve, /\[routes\.(?<route>\w+), \['/gu, 'route');
  const body = found(mount, /type HudEvents = \{(?<body>.*?)\n\};/gsu, 'body').join('\n');
  const events = found(body, /^ {2}(?<key>\w+):/gmu, 'key');
  const sending = Object.keys(draft.root.states['sending']?.on ?? {});

  const upstream = apart(moves('socket-up'), ['hello', 'inspect answer']);
  const local = apart(moves('local-moves'), ['agent']);
  expect(sorted(upstream)).toEqual(sorted(names));
  expect(link).toContain("name: 'hello'");
  expect(link).toContain('"name":"inspect"');
  expect(sorted(local)).toEqual(sorted(names));
  expect(apart(moves('draft-send'), names)).toEqual([]);
  expect(sorted(moves('draft-result'))).toEqual(sorted(sending));
  expect(sorted(moves('agent-http'))).toEqual(sorted(routes));
  const also = crossings.find((item) => item.id === 'agent-http')?.also?.moves ?? [];
  for (const read of also) {
    expect(serve).toContain(`[routes.${read}]:`);
  }
  const drawnEvents = [...moves('page-in'), ...moves('page-out')];
  expect(sorted(drawnEvents)).toEqual(sorted([...new Set(events)]));
  expect(link).toContain("'reload' in frame");
  expect(link).toContain("'inspect' in frame");
  expect(moves('socket-down')).toEqual(['threads frame', 'reload', 'inspect ask']);
  const moved = await source('moves.ts');
  for (const word of moves('agent-watch')) {
    expect(moved).toMatch(new RegExp(`${word} \\$\\{`, 'u'));
  }
});

test('the statechart draws the layer machine as it is built', async () => {
  const drawnLayer: unknown = await Bun.file(
    `${import.meta.dir}/../../../docs/data/hud-layer.config.json`,
  ).json();
  expect(drawnLayer).toEqual({ id: 'layer', ...configOf(layer.root) });
});

test('every boot step the page cites is in the code it names', async () => {
  const page = await Bun.file(`${import.meta.dir}/../../../docs/hud-machines.html`).text();
  const cites = page
    .matchAll(/data-file="(?<file>[^"]+)" data-cite="(?<text>[^"]+)"/gu)
    .map(({ groups }) => ({
      file: groups?.['file'] ?? '',
      text: (groups?.['text'] ?? '').replaceAll('&lt;', '<').replaceAll('&gt;', '>'),
    }))
    .toArray();
  const texts = await Promise.all(cites.map(async ({ file }) => source(file)));
  expect(cites).toHaveLength(10);
  for (const [index, { text }] of cites.entries()) {
    expect(texts[index]).toContain(text);
  }
  for (const event of ['link.server', 'link.static', 'restore'] as const) {
    expect(layer.root.events).toContain(event);
  }
});
