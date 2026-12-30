import { expect, test } from 'bun:test';
import { scratch, spawnOxlint, write } from './_helpers.js';

const { join } = process.getBuiltinModule('node:path');
const { readFileSync } = process.getBuiltinModule('node:fs');

const rule = 'typescript-js/no-unnecessary-type-annotations';
/**
reports only where the name is known to be a string: an unresolved one is `any`, and the annotation is needed
@param {string} name
*/
const annotated = (name) => `export const text: string = ${name};\n`;
const bare = 'export const text = injected;\n';

const directory = scratch('oxlint-typed-');
write(directory, {
  '.oxlintrc.json': {
    categories: { correctness: 'off' },
    jsPlugins: [join(import.meta.dirname, '..', 'plugins', 'typescript-js.js')],
    rules: { [rule]: 'error' },
  },
  'alone/file.ts': `import { injected } from '#library';\n${annotated('injected')}`,
  'fixed/file.ts': annotated('injected'),
  'fixed/globals.d.ts': 'declare const injected: string;\n',
  'fixed/tsconfig.json': {},
  'included/file.ts': annotated('injected'),
  'included/globals.d.ts': 'declare const injected: string;\n',
  'included/silenced.ts': `// oxlint-disable-next-line ${rule}\n${annotated('injected')}`,
  'included/tsconfig.json': {},
  'included/unknown.ts': annotated('missing'),
  'library.ts': "export const injected = String('a');\n",
  'referenced/file.ts': annotated('injected'),
  'referenced/globals.d.ts': 'declare const injected: string;\n',
  // the two name each other
  'referenced/tsconfig.app.json': {
    compilerOptions: { composite: true },
    include: ['*.ts'],
    references: [{ path: './tsconfig.json' }],
  },
  'referenced/tsconfig.json': { files: [], references: [{ path: './tsconfig.app.json' }] },
  'tsconfig.json': {
    compilerOptions: { paths: { '#library': ['./library.ts'] } },
    files: ['library.ts'],
  },
});

// run here, not in a test: a type check on a busy machine outlasts a test's 5 s
/** @type {{ diagnostics: { code: string; filename: string; labels: { span: { line: number } }[] }[] }} */
const reported = spawnOxlint(directory, ['alone', 'included', 'referenced']);
const afterFix = spawnOxlint(directory, ['--fix', 'fixed']);

test('a typed rule reads the types of the tsconfig that includes the file, by reference too, or of the nearest one for a file none includes; a directive silences it', () => {
  const found = reported.diagnostics.map(
    ({ code, filename, labels }) => `${filename}:${labels[0]?.span.line} ${code}`,
  );
  const code = 'typescript-js(no-unnecessary-type-annotations)';
  expect(found.toSorted()).toEqual([
    `alone/file.ts:2 ${code}`,
    `included/file.ts:1 ${code}`,
    `referenced/file.ts:1 ${code}`,
  ]);
});

test("a typed rule's fix is applied, and the fixed text is linted, not the text on disk before it", () => {
  expect(afterFix.diagnostics).toEqual([]);
  const file = join(directory, 'fixed', 'file.ts');
  expect(String(readFileSync(file))).toBe(bare);
});
