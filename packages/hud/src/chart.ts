import type { AnyStateNode } from 'xstate';

/**
A machine's shape in xstate's own JSON config, as the docs' statechart draws it: `type` only when not plain, one target per event, a list where guards pick between several. A target is a sibling by name, any other state by `#` and its id, `''` for a move that stays put.
*/
type Config = {
  initial?: string;
  on?: Record<string, string | string[]>;
  states?: Record<string, Config>;
  type?: 'final' | 'parallel';
};

const targetOf = (from: AnyStateNode, to: AnyStateNode | undefined): string => {
  if (!to) {
    return '';
  }
  return to.parent === from.parent ? to.key : `#${to.id}`;
};

/**
`node` and every state under it, as a statechart config.
*/
const configOf = (node: AnyStateNode): Config => {
  const on = Object.entries(node.on).map(([event, transitions]) => {
    const [only = '', ...more] = transitions.map(({ target }) => targetOf(node, target?.[0]));
    return [event, more.length === 0 ? only : [only, ...more]] as const;
  });
  const states = Object.entries(node.states).map(([key, child]) => [key, configOf(child)] as const);
  const initial = node.initial.target[0]?.key;
  return {
    ...(initial !== undefined && { initial }),
    ...(on.length > 0 && { on: Object.fromEntries(on) }),
    ...(states.length > 0 && { states: Object.fromEntries(states) }),
    ...((node.type === 'final' || node.type === 'parallel') && { type: node.type }),
  };
};

export { type Config, configOf };
