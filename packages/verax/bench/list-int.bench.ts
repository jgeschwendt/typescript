import { type Bench, fill } from './inputs.js';

const bench: Bench = ({ int, list }) => [
  list(int()),
  fill(1000, (at) => at),
  fill(1000, (at) => at, 1.5),
];

export default bench;
