import { type Bench, chain } from './inputs.js';
import type * as Verax from '../src/index.js';

const bench: Bench = ({ nullable, object, optional, string }) => {
  type Linked = {
    next: Linked | null;
    note?: string | undefined;
  };
  const Node: Verax.Schema<Linked> = object('Node', {
    get next() {
      return nullable(Node);
    },
    note: optional(string()),
  });
  return [Node, chain(50, 'end'), chain(50, 0)];
};

export default bench;
