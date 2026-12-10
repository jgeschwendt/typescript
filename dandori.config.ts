// The gates `mise run check` and the agent's Stop hook run (docs/dandori.html).
import type { Gate } from '@jlg/dandori';

// each gate's cost measured on this repo, its place in the order until the log has history
const bunTestMs = 23_000;
const oxfmtMs = 100;
const oxlintMs = 2400;
const steleMs = 200;
const tscMs = 200;

/**
Fix mode runs these first, in this order: oxfmt formats whatever oxlint's fixes rewrote.
*/
const fixers: readonly Gate[] = [
  { command: 'bun --bun oxlint --fix', ms: oxlintMs, name: 'oxlint --fix' },
  { command: 'bun --bun oxfmt', ms: oxfmtMs, name: 'oxfmt' },
];

/**
Each gate that runs is a floodgate span under `mise run check`'s trace (.mise/tasks/span): the
shim execs `floodgate span`, else the command itself; a stamped gate never runs, so has no span.
*/
const span = (name: string, command: string): string =>
  `mise run span -- ${name} -- sh -c '${command.replaceAll("'", String.raw`'\''`)}'`;

const gates: readonly Gate[] = [
  // CI's fmt (bun) job: Bun's own formatter must agree with oxfmt (an unclosed tag passes oxfmt alone)
  {
    command: span('bun.fmt', 'bun fmt --no-script --check'),
    ms: oxfmtMs,
    name: 'bun fmt --check',
  },
  {
    // a worker per core, each file isolated; coverage and its threshold merge across workers
    command: span('bun.test', 'bun test --parallel . ./.changeset'),
    ms: bunTestMs,
    name: 'bun test',
  },
  { command: span('oxfmt', 'bun --bun oxfmt --check'), ms: oxfmtMs, name: 'oxfmt --check' },
  { command: span('oxlint', 'bun --bun oxlint'), ms: oxlintMs, name: 'oxlint' },
  // ※ stele-unstamped
  {
    command: span('stele', 'stele check && stele emit --check'),
    ms: steleMs,
    name: 'stele',
    stamp: false,
  },
  {
    command: span(
      'tsc',
      'bunx tsc -p . && (cd packages/dandori && bunx tsrs -p .) && (cd packages/hud && bunx tsc -p .) && (cd packages/hud-link && bunx tsrs -p .) && cd packages/verax && bunx tsc --noEmit',
    ),
    ms: tscMs,
    name: 'tsc',
  },
];

/**
mise loads .env into every gate's environment, and .gitignore keeps it out of the tree.
*/
const inputs = ['.env'];

export { fixers, gates, inputs };
