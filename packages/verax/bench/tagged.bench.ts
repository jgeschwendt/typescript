import { type Bench, TAGS, fill, tagged } from './inputs.js';

const bench: Bench = ({ id, int, list, literal, object, union }) => [
  list(
    union(
      'Tagged',
      TAGS.map((tag) => object(tag, { __typename: literal(tag), id: id(), value: int() })),
    ),
  ),
  fill(60, tagged),
  fill(60, tagged, { ...tagged(59), value: 'x' }),
];

export default bench;
