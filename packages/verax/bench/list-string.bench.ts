import { type Bench, fill } from './inputs.js';

const bench: Bench = ({ list, string }) => [
  list(string()),
  fill(1000, (at) => `s${at}`),
  fill(1000, (at) => `s${at}`, 1),
];

export default bench;
