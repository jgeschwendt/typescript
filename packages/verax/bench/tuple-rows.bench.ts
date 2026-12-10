import { type Bench, fill } from './inputs.js';

const bench: Bench = ({ float, id, list, tuple }) => [
  list(tuple([id(), tuple([float(), float()])])),
  fill(100, (at) => [`p${at}`, [at, -at]]),
  fill(100, (at) => [`p${at}`, [at, -at]], ['p99', [0, 'x']]),
];

export default bench;
