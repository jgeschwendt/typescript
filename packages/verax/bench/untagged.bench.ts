import { type Bench, fill, untagged } from './inputs.js';

const bench: Bench = ({ int, list, object, string, union }) => [
  list(
    union('Untagged', [
      int(),
      string(),
      object('Point', { x: int(), y: int() }),
      object('Size', { height: int(), width: int() }),
    ]),
  ),
  fill(100, untagged),
  fill(100, untagged, { height: 1 }),
];

export default bench;
