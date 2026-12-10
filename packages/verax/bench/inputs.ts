// inputs the bench files share; not a `.bench.ts`, so run.ts never takes it for a group
import type * as Verax from '../src/index.js';

/**
A group's default export: its schema, a valid input and an input that fails only at its end, built from the copy of verax it is handed.
*/
type Bench = (verax: typeof Verax) => readonly [Verax.Schema, unknown, unknown];

const chain = (depth: number, note: unknown): unknown =>
  depth === 0 ? { next: null, note } : { next: chain(depth - 1, note), note: `n${depth}` };

/**
`count` items, the last one `last` when given: an invalid input fails only at its end.
*/
const fill = (count: number, item: (at: number) => unknown, last?: unknown): unknown[] => {
  const items = Array.from({ length: count }, (_, at) => item(at));
  if (last !== undefined) {
    items[count - 1] = last;
  }
  return items;
};

const flat = (at: number) => ({
  active: at % 2 === 0,
  age: 20 + (at % 50),
  email: `user${at}@example.com`,
  id: `u${at}`,
  name: `User ${at}`,
  score: at * 1.5,
});

const flats = new WeakMap<typeof Verax, Verax.Schema<ReturnType<typeof flat>>>();

/**
The one Flat schema of a copy of verax: flat measures it and refine wraps it, as one program would share it.
*/
const flatSchema = (verax: typeof Verax) => {
  const schema =
    flats.get(verax) ??
    verax.object('Flat', {
      active: verax.boolean(),
      age: verax.int(),
      email: verax.string(),
      id: verax.id(),
      name: verax.string(),
      score: verax.float(),
    });
  flats.set(verax, schema);
  return schema;
};

const item = (at: number) => ({
  discount: at % 3 === 0 ? null : 0.1,
  note: at % 2 === 0 ? undefined : `note ${at}`,
  price: 9.99 + at,
  quantity: at + 1,
  sku: `sku-${at}`,
  status: at % 4 === 0 ? 'BACKORDER' : 'IN_STOCK',
});

const order = (last?: unknown) => ({
  customer: { id: 'c1', name: 'Customer' },
  id: 'o1',
  items: fill(20, item, last),
  placedAt: '2026-11-23T00:00:00Z',
});

const TAGS = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot'] as const;

const tagged = (at: number) => ({ __typename: TAGS[at % TAGS.length], id: `t${at}`, value: at });

const untagged = (at: number) =>
  [at, `s${at}`, { x: at, y: -at }, { height: at, width: at + 1 }][at % 4];

const wide = (zip: unknown) => ({
  age: 40,
  city: 'Springfield',
  country: 'US',
  email: 'wide@example.com',
  first: 'Ada',
  last: 'Lovelace',
  phone: '555-0100',
  street: '1 Main St',
  tier: 'GOLD',
  zip,
});

export { type Bench, chain, fill, flat, flatSchema, item, order, TAGS, tagged, untagged, wide };
