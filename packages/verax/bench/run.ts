// verax benchmark: every sample comes from a fresh process holding one case and one copy of verax;
// two copies in one process measured up to 35% apart on identical code, the later-compiled slower
import type { Bench } from './inputs.js';
import type * as Verax from '../src/index.js';

const argv = process.argv.slice(2);
const option = (name: string): string | undefined => {
  const at = argv.indexOf(`--${name}`);
  return at === -1 ? undefined : argv[at + 1];
};
const base = option('base');
/**
A saved run to compare against: weaker than `--base`, as nothing interleaves it, so drift between the two runs stays in Δ.
*/
const from = option('from');
/**
Percent a case may slow past its noise before the run exits 1.
*/
const limit = Number(option('fail-over') ?? Infinity);
if (Number.isNaN(limit)) {
  throw new TypeError('--fail-over takes a percent');
}
if (limit !== Infinity && base === undefined && from === undefined) {
  throw new Error('--fail-over needs a baseline: --base or --from');
}
if (base !== undefined && from !== undefined) {
  throw new Error('--base and --from each name the baseline: give one');
}
/**
Milliseconds of sampling per case, every process together.
*/
const budget = Number(option('time') ?? 1000);
/**
Milliseconds one sample runs: long enough that timer resolution and loop overhead vanish.
*/
const SLICE = 2;
/**
Samples one process takes; more time buys more processes, as a process's JIT lands a case in one of a few modes some 10% apart, however long it runs.
*/
const TURNS = 12;
/**
Processes per side and case.
*/
const ROUNDS = Math.max(4, Math.round(budget / TURNS / SLICE / (base === undefined ? 1 : 2)));

if (typeof Bun === 'undefined') {
  // src imports `./core.js`; node strips types but resolves only the file named
  process.getBuiltinModule('node:module').registerHooks({
    resolve: (specifier, context, next) =>
      next(specifier.replace(/^(?<file>\.{1,2}\/.+)\.js$/u, '$<file>.ts'), context),
  });
}

const fs = process.getBuiltinModule('node:fs');
const SUFFIX = '.bench.ts';
/**
Every `bench/<group>.bench.ts`, by group name, loaded in every process: the warm-up runs every schema.
*/
const benches = await Promise.all(
  fs
    .readdirSync(import.meta.dirname)
    .filter((file) => file.endsWith(SUFFIX))
    .map((file) => file.slice(0, -SUFFIX.length))
    .toSorted((left, right) => left.localeCompare(right))
    .map(async (group) => {
      const bench = (await import(`./${group}${SUFFIX}`)) as { default: Bench };
      return [group, bench.default] as const;
    }),
);

/**
Twenty turns of every verb over every `warm` schema and input, before any case is measured.
*/
const heat = (verax: typeof Verax, warm: readonly (readonly [Verax.Schema, unknown])[]): void => {
  for (let turn = 0; turn < 20; turn += 1) {
    for (const [schema, input] of warm) {
      verax.is(input, schema);
      verax.validate(input, schema);
      try {
        verax.parse(input, schema);
      } catch {
        // half the inputs are invalid
      }
    }
  }
};

/**
Every case as a call, each group's schema run through each verb on its valid and its invalid input; built from the copy it measures, whose WeakMaps know only its own schemas.
*/
const cases = (verax: typeof Verax) => {
  const { float, id, int, list, nullable, optional, record, string } = verax;
  const groups = benches.map(([group, build]) => [group, build(verax)] as const);
  // every verb runs every schema, beside more lists and records of leaves, before any is measured:
  // an app's call sites see many schemas, and a case measured as the only one run would flatter it
  const lists = [
    Array.from({ length: 100 }, (_, at) => at),
    Array.from({ length: 100 }, (_, at) => String(at)),
  ];
  const warm: (readonly [Verax.Schema, unknown])[] = [
    ...groups.flatMap(([, [schema, valid, invalid]]) => [
      [schema, valid] as const,
      [schema, invalid] as const,
    ]),
    ...[verax.boolean(), float(), id(), nullable(int()), optional(string())].flatMap((of) =>
      lists.flatMap((items) => [
        [list(of), items] as const,
        [record(of), Object.fromEntries(items.entries())] as const,
      ]),
    ),
  ];
  heat(verax, warm);
  return groups.flatMap(([name, [schema, valid, invalid]]) => {
    if (!verax.is(valid, schema) || verax.is(invalid, schema)) {
      throw new Error(`${name}: inputs are not one valid, one invalid`);
    }
    return (
      [
        ['valid', valid],
        ['invalid', invalid],
      ] as const
    ).flatMap(([kind, input]) => [
      { name: `${name}.is.${kind}`, run: () => verax.is(input, schema) },
      {
        name: `${name}.parse.${kind}`,
        run: () => {
          try {
            return verax.parse(input, schema);
          } catch (error) {
            return error;
          }
        },
      },
      { name: `${name}.validate.${kind}`, run: () => verax.validate(input, schema) },
    ]);
  });
};

const load = async (side: string) => {
  const url =
    side === 'base'
      ? new URL(`${base?.replace(/\/$/u, '')}/index.ts`, `file://${process.cwd()}/`)
      : new URL('../src/index.ts', import.meta.url);
  return cases((await import(url.href)) as typeof Verax);
};

/**
One process's samples of one case, in nanoseconds per call: calibrated to a slice, the first three only warming.
*/
const measure = async (name: string, side: string): Promise<number[]> => {
  const all = await load(side);
  const { run } = all.find((each) => each.name === name) as { run: () => unknown };
  const sink = { value: undefined as unknown };
  const time = (count: number): number => {
    const start = performance.now();
    for (let index = 0; index < count; index += 1) {
      sink.value = run();
    }
    return ((performance.now() - start) * 1e6) / count;
  };
  let count = 1;
  while (time(count) * count < 1e6) {
    count *= 2;
  }
  count = Math.max(1, Math.round((SLICE * 1e6) / time(count)));
  return Array.from({ length: TURNS + 3 }, () => time(count)).slice(3);
};

const mean = (values: readonly number[]): number =>
  values.reduce((total, value) => total + value, 0) / values.length;

/**
The interquartile mean of `values` and its standard error, as a fraction of it: process results cluster in a few JIT modes, which a median jumps between and a mean of the middle half weighs.
*/
const center = (values: readonly number[]): readonly [number, number] => {
  const sorted = values.toSorted((left, right) => left - right);
  const { length } = sorted;
  const cut = Math.floor(length / 4);
  const kept = sorted.slice(cut, length - cut);
  const [low = 0, high = 0] = [kept[0], kept.at(-1)];
  // the trimmed mean's error, from the winsorized variance
  const winsorized = sorted.map((value) => Math.min(Math.max(value, low), high));
  const middle = mean(winsorized);
  const variance = mean(winsorized.map((value) => (value - middle) ** 2)) * (length / (length - 1));
  const average = mean(kept);
  return [average, Math.sqrt(variance / length) / (kept.length / length) / average];
};

const cell = (value: number | string): string =>
  (typeof value === 'number' ? value.toFixed(value < 100 ? 1 : 0) : value).padStart(10);
const percent = (fraction: number): string => `${(fraction * 100).toFixed(1)}%`;
const write = (line: string): void => {
  process.stdout.write(`${line}\n`);
};

/**
One child process measuring `name` on `side`: this script, on this runtime.
*/
const spawn = (name: string, side: string): number[] => {
  const command = [
    process.execPath,
    ...process.execArgv,
    process.argv[1] as string,
    ...argv,
    '--case',
    name,
    '--side',
    side,
  ];
  const out =
    typeof Bun === 'undefined'
      ? process
          .getBuiltinModule('node:child_process')
          .spawnSync(command[0] as string, command.slice(1), {
            stdio: ['ignore', 'pipe', 'inherit'],
          })
          .stdout.toString()
      : Bun.spawnSync(command, { stderr: 'inherit' }).stdout.toString();
  return JSON.parse(out) as number[];
};

const only = option('case');
if (only === undefined) {
  const filter = option('filter') ?? '';
  const all = await load('work');
  const names = all.map(({ name }) => name).filter((name) => name.includes(filter));
  const width = Math.max(...names.map((name) => name.length));
  const hasBaseline = base !== undefined || from !== undefined;
  const columns = hasBaseline ? ['base', 'work', 'min', 'Δ', '±'] : ['ns/op', 'min', '±'];
  // a saved row's center and standard error, from `ns` alone or the `work` side of an A/B; its noise is twice the error
  const saved = new Map(
    (
      JSON.parse(from === undefined ? '[]' : fs.readFileSync(from, 'utf8')) as {
        name: string;
        noise: number;
        ns?: number;
        work?: number;
      }[]
    ).map((row) => [row.name, [row.work ?? row.ns, row.noise / 2] as const]),
  );
  write(`${'case'.padEnd(width)}${columns.map((column) => cell(column)).join('')}`);
  const results = [];
  const over = [];
  for (const name of names) {
    const means = { base: [] as number[], work: [] as number[] };
    let min = Infinity;
    for (let round = 0; round < ROUNDS; round += 1) {
      // processes alternate sides, the lead swapping each round, so drift lands on both
      const sides = (
        base === undefined ? ['work'] : round % 2 === 0 ? ['base', 'work'] : ['work', 'base']
      ) as readonly (keyof typeof means)[];
      for (const side of sides) {
        const samples = spawn(name, side);
        means[side].push(center(samples)[0]);
        min = side === 'work' ? Math.min(min, ...samples) : min;
      }
    }
    const [work, error] = center(means.work);
    const [before, spread] =
      base === undefined ? (saved.get(name) ?? [undefined, 0]) : center(means.base);
    if (!hasBaseline) {
      // twice the standard error: a later run outside it differs
      results.push({ min, name, noise: 2 * error, ns: work });
      write(`${name.padEnd(width)}${cell(work)}${cell(min)}${cell(percent(2 * error))}`);
    } else if (before === undefined) {
      write(
        `${name.padEnd(width)}${['—', work, min, '—', '—'].map((value) => cell(value)).join('')}`,
      );
    } else {
      const delta = work / before - 1;
      // twice the standard error of the ratio: a delta inside it is noise
      const noise = 2 * Math.hypot(error, spread);
      results.push({ base: before, delta, min, name, noise, work });
      if (delta > noise + limit / 100) {
        over.push(`${name}: Δ +${percent(delta)} over ± ${percent(noise)} + ${limit}%`);
      }
      const values = [
        before,
        work,
        min,
        `${delta >= 0 ? '+' : ''}${percent(delta)}`,
        percent(noise),
      ];
      write(`${name.padEnd(width)}${values.map((value) => cell(value)).join('')}`);
    }
  }
  const json = option('json');
  if (json !== undefined) {
    fs.writeFileSync(json, JSON.stringify(results, undefined, 2));
  }
  for (const line of over) {
    write(line);
  }
  process.exitCode = over.length === 0 ? 0 : 1;
} else {
  write(JSON.stringify(await measure(only, option('side') ?? 'work')));
}
