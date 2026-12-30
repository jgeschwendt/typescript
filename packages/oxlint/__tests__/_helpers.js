import { afterAll } from 'bun:test';
import { defineConfig } from '../index.js';

const { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } =
  process.getBuiltinModule('node:fs');
const { tmpdir } = process.getBuiltinModule('node:os');
const { basename, dirname, join } = process.getBuiltinModule('node:path');

// packages/oxlint/node_modules first: bump oxlint in both package.json files, or the snapshots keep the old catalog
const oxlintDirectory = dirname(Bun.fileURLToPath(import.meta.resolve('oxlint/package.json')));
const oxlintBin = join(oxlintDirectory, 'bin', 'oxlint');

/** every environment on: the most any consumer gets */
const everything = { bun: true, next: true, react: true, typescript: true };
const config = defineConfig({ env: everything });
const overrides = config.overrides ?? [];
/** @type {Set<string>} the root's plugins and every override's, as catalog scopes */
const enabledScopes = new Set(
  [config, ...overrides].flatMap(({ plugins = [] }) =>
    plugins.map((plugin) => plugin.replaceAll('-', '_')),
  ),
);

/**
@param {string} root
@param {Record<string, unknown>} files a string is written as is, anything else as JSON
*/
const write = (root, files) => {
  for (const [name, source] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), typeof source === 'string' ? source : JSON.stringify(source));
  }
};

/** a shared config wrapping the base, as a consumer's oxlint.config.js loads it */
const wrapper = `import { defineConfig } from '${join(import.meta.dirname, '..', 'index.js')}';
export default (config) => defineConfig(config);`;

/**
the config at `path` below cwd, built through the wrapper with `own`; cwd sits one directory below `files`, so detection has to walk up
@param {Record<string, unknown>} files
@param {Record<string, unknown>} [own]
@param {string} [path]
@returns {Promise<import('oxlint').OxlintConfig>}
*/
const within = async (files, own, path = 'oxlint.config.js') => {
  const directory = mkdtempSync(join(tmpdir(), 'oxlint-define-'));
  const cwd = process.cwd();
  write(directory, {
    [`nested/${path}`]: `import wrap from ${JSON.stringify(join(directory, 'nested', 'wrapper.js'))};\nexport default wrap(${JSON.stringify(own)});\n`,
    'nested/wrapper.js': wrapper,
    ...files,
  });
  try {
    process.chdir(join(directory, 'nested'));
    const { default: built } = await import(join(process.cwd(), path));
    return built;
  } finally {
    process.chdir(cwd);
    rmSync(directory, { force: true, recursive: true });
  }
};

/**
runs oxlint in `cwd` for a JSON report and parses it, throwing with oxlint's own output when it is not JSON
@param {string} cwd
@param {string[]} flags
@param {string[]} [command] a runtime and oxlint's bin, so neither the exec bit nor PATH matters
*/
const spawnOxlint = (cwd, flags, command = [process.execPath, oxlintBin]) => {
  const out = join(cwd, 'oxlint.out');
  // stdout to a file: a piped read came back truncated on linux CI (observed 2026-09-09);
  // a Bun.file stdout overwrites without truncating, so empty it for a reused cwd (verified 2026-10-14 · probe)
  writeFileSync(out, '');
  const { exitCode, stderr } = Bun.spawnSync([...command, '--format', 'json', ...flags], {
    cwd,
    stdout: Bun.file(out),
  });
  const text = String(readFileSync(out));
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`oxlint exited ${exitCode}: ${text}${stderr.toString()}`);
  }
};

/** @typedef {{ category: string; scope: string; type_aware: boolean; value: string }} Rule */

/** @returns {Map<string, Rule>} the enabled plugins' rules by `scope/name` */
const loadRules = () => {
  const directory = mkdtempSync(join(tmpdir(), 'oxlint-rules-'));
  // --rules still loads config, so hand it an empty one
  write(directory, { 'empty.json': '{}' });
  /** @type {Rule[]} */
  const report = spawnOxlint(directory, ['-c', 'empty.json', '--rules']);
  rmSync(directory, { force: true, recursive: true });
  return new Map(
    report
      .filter((rule) => enabledScopes.has(rule.scope))
      .map((rule) => [`${rule.scope}/${rule.value}`, rule]),
  );
};

const ruleNames = [
  ...new Set(
    [config.rules, ...overrides.map((override) => override.rules)].flatMap((rules) =>
      Object.keys(rules ?? {}),
    ),
  ),
];

const jsScopes = new Set(
  (config.jsPlugins ?? []).map((entry) =>
    typeof entry === 'string' ? basename(entry, '.js') : entry.name,
  ),
);

/**
a fresh temp dir, removed after the calling file's tests
@param {string} prefix
@param {number} [timeout]
*/
const scratch = (prefix, timeout) => {
  const directory = mkdtempSync(join(tmpdir(), prefix));
  afterAll(() => {
    rmSync(directory, { force: true, recursive: true });
  }, timeout);
  return directory;
};

/**
the catalog spells scope hyphens as underscores (`jsx-a11y` → `jsx_a11y`)
@param {string} name
*/
const ruleKey = (name) =>
  name.includes('/')
    ? name.replace(/^[^/]*/u, (scope) => scope.replaceAll('-', '_'))
    : `eslint/${name}`;

export {
  config,
  enabledScopes,
  everything,
  jsScopes,
  loadRules,
  overrides,
  ruleKey,
  ruleNames,
  scratch,
  spawnOxlint,
  within,
  write,
};
export { off } from '../index.js';
