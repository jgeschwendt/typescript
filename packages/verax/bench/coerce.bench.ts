import { type Bench, fill } from './inputs.js';

const bench: Bench = ({ coerce, int, list }) => [
  list(coerce(int(), Number)),
  fill(100, String),
  fill(100, String, 'x'),
];

export default bench;
