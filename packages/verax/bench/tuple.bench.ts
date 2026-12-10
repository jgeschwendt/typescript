import { type Bench, flat } from './inputs.js';

const bench: Bench = (verax) => [
  verax.tuple([
    verax.boolean(),
    verax.int(),
    verax.string(),
    verax.id(),
    verax.string(),
    verax.float(),
  ]),
  Object.values(flat(1)),
  [...Object.values(flat(1)).slice(0, 5), 'x'],
];

export default bench;
