import { expect, test } from 'bun:test';

const { mkdtempSync } = process.getBuiltinModule('node:fs');
const { tmpdir } = process.getBuiltinModule('node:os');

const directory = mkdtempSync(`${tmpdir()}/hud-layer-`);
Bun.argv.splice(2, Infinity, directory, '--layer', 'next', '--store', `${directory}/store.json`);
/**
What starting the server throws, or the module when it starts.
*/
const started = async (): Promise<unknown> => {
  try {
    return await import('./serve.js');
  } catch (error) {
    return error;
  }
};

// serve.js reads argv once at import: this file needs `bun test --isolate`
test('--layer takes old alone: any other value fails the start, before the server listens', async () => {
  expect(await started()).toEqual(new Error('@jlg/hud: --layer takes old, not next'));
});
