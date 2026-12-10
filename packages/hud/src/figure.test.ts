// docs/hud.html's figure (docs/charts/stack.js) draws its card faces and, on a static host, its sample threads from
// docs/data: both are pinned here to the thread machine and the store's shape.
import { type Life, stateOf, turns, works } from '@jlg/hud-link/thread';
import { expect, test } from 'bun:test';

type Face = { ends: string[]; groups: { name: string; states: string[] }[]; work: string[] };

const data = `${import.meta.dir}/../../../docs/data`;
const isFace = (value: unknown): value is Face =>
  typeof value === 'object' &&
  value !== null &&
  Object.hasOwn(value, 'ends') &&
  Object.hasOwn(value, 'groups') &&
  Object.hasOwn(value, 'work');
const raw: unknown = await Bun.file(`${data}/hud-thread.json`).json();
// the find narrows the file's JSON; a mismatch leaves an empty face, which the tests then fail on
const face = [raw].find((value) => isFace(value)) ?? { ends: [], groups: [], work: [] };
const sorted = (items: string[]): string[] =>
  items.toSorted((left, right) => left.localeCompare(right));

test("the figure's card face names every kept state of the thread machine's turn", () => {
  const drawn = [
    ...face.groups.flatMap(({ name, states }) => states.map((state) => `${name} · ${state}`)),
    ...face.ends,
  ];
  // a deleted thread is never kept, so no card shows it
  const kept = Object.keys(turns).filter((state) => state !== 'deleted');
  expect(sorted(drawn)).toEqual(sorted(kept));
});

test("the figure's card face names every state of the thread machine's work", () => {
  expect(sorted(face.work)).toEqual(sorted(Object.keys(works)));
});

type Sample = Life & {
  context: Record<'label' | 'selector' | 'tag', string>;
  id: string;
  messages: { text: string }[];
};
const isSample = (value: unknown): value is Sample =>
  typeof value === 'object' &&
  value !== null &&
  ['context', 'id', 'messages', 'read', 'status', 'turn'].every((key) => Object.hasOwn(value, key));

test("the figure's sample threads are synthetic, in the store's fields, each in a state the machine keeps", async () => {
  const file: unknown = await Bun.file(`${data}/hud-samples.json`).json();
  const list: unknown[] = Array.isArray(file) ? file : [];
  const samples = list.filter((value) => isSample(value));
  expect(samples.length).toBeGreaterThan(0);
  expect(samples).toHaveLength(list.length);
  for (const sample of samples) {
    const fields = ['label', 'selector', 'tag'].map(
      (key) => typeof Reflect.get(sample.context, key),
    );
    expect(fields).toEqual(['string', 'string', 'string']);
    expect(sample.id).toStartWith('sample-');
    expect(Object.keys(turns).filter((state) => state !== 'deleted')).toContain(stateOf(sample));
    expect(sample.messages.every(({ text }) => text.startsWith('sample: '))).toBe(true);
  }
});
