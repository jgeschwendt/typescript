import { type Bench, fill } from './inputs.js';

const bench: Bench = ({ float, record }) => [
  record(float()),
  Object.fromEntries(fill(100, (at) => [`k${at}`, at / 2]) as [string, unknown][]),
  Object.fromEntries(fill(100, (at) => [`k${at}`, at / 2], ['k99', 'x']) as [string, unknown][]),
];

export default bench;
