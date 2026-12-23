/**
 * When a `--since` run says it selected no mutant. The native core is stubbed with one mutant on
 * line 1, and the command runner starts no process for a run with nothing to test.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';

import { discard } from './__fixtures__/scratch-dir.js';
import { loadOptions, type Options } from './config.js';
import { run } from './coordinator.js';
import { shardOf } from './lanes.js';
import { stderr } from './runtime.js';

const ID = 'a1';
vi.mock('./native.js', () => ({
  native: () => ({
    instrumentFiles: (files: { path: string; source: string }[]) =>
      files.map((f) => ({ path: f.path, code: f.source, mutants: [{ id: ID, mutatorName: 'BooleanLiteral', replacement: 'false', start: { line: 1, column: 18 }, end: { line: 1, column: 22 }, ignoredReason: 'stub' }] })),
  }),
}));

/** The environment without git's own variables: lefthook's pre-push exports `GIT_DIR`, and a scratch `git init` must not inherit it (scripts/git-env-lock.test.ts). */
const withoutGit = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));

const root = mkdtempSync(path.join(tmpdir(), 'oxmutate-since-'));
afterAll(() => discard(root));
const git = (...args: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd: root, encoding: 'utf8', env: withoutGit() });
const source = (first: string, second: string): void => writeFileSync(path.join(root, 'a.ts'), `export const a = ${first};\nexport const b = ${second};\n`);
source('true', '1');
git('init', '-q');
git('add', '.');
git('commit', '-qm', 'base');

let said: string;
beforeEach(() => {
  said = '';
  vi.spyOn(stderr, 'write').mockImplementation((chunk) => {
    said += String(chunk);
    return true;
  });
});
afterEach(() => vi.restoreAllMocks());

const runSince = async (extra: Partial<Options> = {}): Promise<number> => {
  const options = await loadOptions(root, { mutate: ['a.ts'], since: 'HEAD', commandRunner: 'node --version', reporters: [], incremental: false, ...extra });
  return (await run(options)).mutants.length;
};
const MESSAGE = 'oxmutate: --since HEAD selected no mutant';

it('says so when the changed lines hold no mutant', async () => {
  source('true', '2');
  expect(await runSince()).toBe(0);
  expect(said).toContain(MESSAGE);
});

it("leaves it to the first run when the frozen oracle repeats it with the base ref's tests", async () => {
  source('true', '2');
  expect(await runSince({ testOverrides: {} })).toBe(0);
  expect(said).not.toContain(MESSAGE);
});

it('is silent when the change has a mutant, on the shard that owns it and on the one that does not', async () => {
  source('!0', '1');
  const index = shardOf(ID, 2);
  expect(await runSince({ shard: { index, count: 2 } })).toBe(1);
  expect(await runSince({ shard: { index: 1 - index, count: 2 } })).toBe(0);
  expect(said).not.toContain(MESSAGE);
});
