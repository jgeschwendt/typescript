import { type Bench, flat, flatSchema } from './inputs.js';

const bench: Bench = (verax) => [
  verax.refine(flatSchema(verax), 'Expected a name', (each) => each.name.length > 0),
  flat(2),
  { ...flat(2), name: '' },
];

export default bench;
